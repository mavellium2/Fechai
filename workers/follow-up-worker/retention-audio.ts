import type { Prisma } from "@prisma/client";
import { prisma } from "../../src/lib/prisma";
import { tryRecordAudit } from "../../src/modules/audit/log";
import { deleteVoiceObject, voiceObjectKey } from "../../src/modules/voice/storage";
import { sharedVoiceObjectKeys } from "../../src/modules/voice/shared-objects";
import { auditRetentionBatch, eligibleConversation, lockRetentionApproval, type RetentionApproval } from "./retention-approval";

type AudioRow = { reference: string; recordedAt: Date | null; isTest: boolean };

/** A data é da referência. Uma cópia mais nova ou sem data protege o arquivo inteiro. */
async function audioGroups(tx: Prisma.TransactionClient, tenantId: string, conversationId: string) {
  const messages = await tx.$queryRaw<AudioRow[]>`
    SELECT m."audioUrl" AS reference, m."createdAt" AS "recordedAt", FALSE AS "isTest"
    FROM "Message" m JOIN "Conversation" c ON c.id = m."conversationId"
    WHERE c."tenantId" = ${tenantId} AND c.id = ${conversationId} AND m."audioUrl" IS NOT NULL
    FOR UPDATE OF m
  `;
  const surveys = await tx.$queryRaw<AudioRow[]>`
    SELECT "commentAudioUrl" AS reference, "commentAt" AS "recordedAt", "isTest"
    FROM "SatisfactionSurvey" WHERE "tenantId" = ${tenantId} AND "conversationId" = ${conversationId}
      AND "commentAudioUrl" IS NOT NULL FOR UPDATE
  `;
  const groups = new Map<string, AudioRow[]>();
  for (const row of [...messages, ...surveys]) {
    const key = voiceObjectKey({ tenantId, conversationId, reference: row.reference }) ?? row.reference;
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  return groups;
}

async function purgeConversationAudio(approval: RetentionApproval, now: Date, cutoff: Date, conversationId: string) {
  const { tenantId } = approval;
  const seen = new Set<string>();
  let failed = false;
  for (;;) {
    // Um objeto por transação. A referência persiste se a confirmação da origem falhar.
    const outcome = await prisma.$transaction(async (tx) => {
      if (!await lockRetentionApproval(tx, approval, now)) return "skipped";
      await tx.$queryRaw`
        SELECT c.id FROM "Conversation" c JOIN "Lead" l ON c."leadId" = l.id AND l."tenantId" = c."tenantId"
        WHERE c."tenantId" = ${tenantId} AND c.id = ${conversationId} FOR UPDATE OF c, l
      `;
      const eligible = await tx.conversation.findFirst({
        where: { ...eligibleConversation(approval), id: conversationId }, select: { id: true },
      });
      if (!eligible) return "done";
      const groups = await audioGroups(tx, tenantId, conversationId);
      for (const [key, rows] of groups) {
        if (seen.has(key) || !rows.some((row) => row.recordedAt && row.recordedAt < cutoff && !row.isTest)) continue;
        seen.add(key);
        const refs = [...new Set(rows.map((row) => row.reference))];
        const scope = { tenantId, conversationId };
        const hold = rows.some((row) => row.isTest || !row.recordedAt || row.recordedAt >= cutoff)
          || refs.some((reference) => reference.startsWith("migrating:") || !voiceObjectKey({ ...scope, reference }))
          || (await sharedVoiceObjectKeys(tx, tenantId, conversationId)).has(key);
        if (hold) {
          await auditRetentionBatch(tx, approval, { audioHeld: 1 });
          return "held";
        }
        // A URL legada remove também as variantes privadas da mesma cópia.
        const legacy = refs.find((ref) => !ref.startsWith("private:"));
        for (const reference of legacy ? [legacy] : refs) {
          if (!await deleteVoiceObject({ ...scope, reference })) {
            await auditRetentionBatch(tx, approval, { audioFailures: 1 });
            return "failed";
          }
        }
        const messages = await tx.message.updateMany({
          where: { conversationId, conversation: { tenantId }, audioUrl: { in: refs }, createdAt: { lt: cutoff } },
          data: { audioUrl: null },
        });
        const surveys = await tx.satisfactionSurvey.updateMany({
          where: { tenantId, conversationId, isTest: false, commentAudioUrl: { in: refs }, commentAt: { lt: cutoff } },
          data: { commentAudioUrl: null },
        });
        const audioReferences = messages.count + surveys.count;
        if (audioReferences !== rows.length) throw new Error("Houve alteração nas referências de áudio.");
        await auditRetentionBatch(tx, approval, { audioObjects: 1, audioReferences });
        return "removed";
      }
      return "done";
    }, { timeout: 240_000 });
    if (outcome === "failed") failed = true;
    if (outcome === "done" || outcome === "skipped") return { skipped: outcome === "skipped", failed };
  }
}

export async function purgeExpiredAudio(approval: RetentionApproval, now: Date, cutoff: Date) {
  const result = { skipped: false, failed: false };
  let after: string | undefined;
  for (;;) {
    const batch = await prisma.conversation.findMany({
      where: {
        ...eligibleConversation(approval), ...(after && { id: { gt: after } }),
        OR: [
          { messages: { some: { audioUrl: { not: null }, createdAt: { lt: cutoff } } } },
          { satisfactionSurveys: { some: {
            tenantId: approval.tenantId, isTest: false, commentAudioUrl: { not: null }, commentAt: { lt: cutoff },
          } } },
        ],
      },
      orderBy: { id: "asc" }, take: 25, select: { id: true },
    });
    // A origem externa não participa da transação. Registre o início antes do primeiro DELETE.
    if (!after && batch.length && !await tryRecordAudit({
      event: "privacy.retention_audio_started", actor: { role: "SYSTEM" }, tenantId: approval.tenantId,
      target: { type: "RetentionPolicy", id: approval.tenantId }, meta: { revision: approval.revision },
    })) throw new Error("A remoção de mídia exige auditoria.");
    for (const { id } of batch) {
      const current = await purgeConversationAudio(approval, now, cutoff, id);
      if (current.failed) result.failed = true;
      if (current.skipped) return { ...result, skipped: true };
    }
    if (batch.length < 25) return result;
    after = batch[batch.length - 1].id;
  }
}
