import { Prisma } from "@prisma/client";
import { prisma } from "../../src/lib/prisma";
import { logProtectedFailure } from "../../src/lib/protected-log";
import { tryRecordAudit } from "../../src/modules/audit/log";
import {
  auditRetentionBatch, eligibleConversation, lockRetentionApproval, readRetentionApprovals,
  retentionCutoff, type RetentionApproval,
} from "./retention-approval";
import { purgeExpiredAudio } from "./retention-audio";

const BATCH_SIZE = 50;
const REMOVED = "[Conteúdo removido por retenção]";

async function purgeConversations(approval: RetentionApproval, now: Date, cutoff: Date) {
  const { tenantId } = approval;
  const expiredInsight = {
    tenantId, updatedAt: { lt: cutoff },
    OR: [{ city: { not: null } }, { cityKey: { not: null } }, { procedure: { not: null } },
      { firstQuestionText: { not: null } }, { lossReasonText: { not: null } }],
  };
  const expiredComment = { tenantId, isTest: false, commentAt: { lt: cutoff }, comment: { not: null } };
  const eligible: Prisma.ConversationWhereInput = {
    ...eligibleConversation(approval),
    updatedAt: { lt: cutoff }, needsHuman: false,
    AND: [
      { OR: [{ lastInboundAt: null }, { lastInboundAt: { lt: cutoff } }] },
      { OR: [{ whatsappInboundAt: null }, { whatsappInboundAt: { lt: cutoff } }] },
      { OR: [{ summaryAt: null }, { summaryAt: { lt: cutoff } }] },
    ],
    handoffNotices: { none: { tenantId, status: "waiting" } },
    messages: { none: { createdAt: { gte: cutoff } } },
    OR: [
      { messages: { some: { content: { not: REMOVED } } } },
      { summary: { not: null } }, { variables: { not: Prisma.DbNull } }, { whatsappInbound: { not: Prisma.DbNull } },
      { insight: { is: expiredInsight } }, { satisfactionSurveys: { some: expiredComment } },
    ],
  };
  let after: string | undefined;
  for (;;) {
    const page = await prisma.conversation.findMany({
      where: { ...eligible, ...(after && { id: { gt: after } }) },
      select: { id: true }, orderBy: { id: "asc" }, take: BATCH_SIZE,
    });
    if (!page.length) return true;

    const approved = await prisma.$transaction(async (tx) => {
      if (!await lockRetentionApproval(tx, approval, now)) return false;
      const ids = page.map(({ id }) => id);
      // A reconsulta depois da trava protege mensagens novas e pedidos de eliminação concomitantes.
      await tx.$queryRaw`
        SELECT c.id FROM "Conversation" c JOIN "Lead" l ON l.id = c."leadId" AND l."tenantId" = c."tenantId"
        WHERE c."tenantId" = ${tenantId} AND c.id IN (${Prisma.join(ids)})
        ORDER BY c.id FOR UPDATE OF c, l
      `;
      const batch = await tx.conversation.findMany({ where: { ...eligible, id: { in: ids } }, select: { id: true } });
      if (!batch.length) return true;
      const conversationId = { in: batch.map(({ id }) => id) };
      const messages = await tx.message.updateMany({
        where: { conversationId, conversation: { tenantId }, content: { not: REMOVED }, createdAt: { lt: cutoff } },
        data: { content: REMOVED },
      });
      const insights = await tx.conversationInsight.updateMany({
        where: { ...expiredInsight, conversationId },
        data: { city: null, cityKey: null, procedure: null, firstQuestionText: null, lossReasonText: null },
      });
      const comments = await tx.satisfactionSurvey.updateMany({
        where: { ...expiredComment, conversationId }, data: { comment: null },
      });
      // Preservar updatedAt, identificação técnica, opt-out e os indicadores do atendimento.
      await tx.$executeRaw`
        UPDATE "Conversation" SET summary = NULL, "summaryAt" = NULL, "summaryMsgCount" = NULL,
          variables = NULL, "editedVariables" = ARRAY[]::text[], "whatsappInbound" = NULL
        WHERE "tenantId" = ${tenantId} AND id IN (${Prisma.join(conversationId.in)})
      `;
      await auditRetentionBatch(tx, approval, {
        conversations: batch.length, messages: messages.count, insights: insights.count, comments: comments.count,
      });
      return true;
    }, { timeout: 30_000 });
    if (!approved) return false;
    if (page.length < BATCH_SIZE) return true;
    after = page[page.length - 1].id;
  }
}

async function purgeLoginAttempts(cutoff: Date) {
  for (;;) {
    const count = await prisma.$transaction(async (tx) => {
      const page = await tx.loginAttempt.findMany({
        where: { createdAt: { lt: cutoff } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: BATCH_SIZE, select: { id: true },
      });
      if (!page.length) return 0;
      const deleted = await tx.loginAttempt.deleteMany({
        where: { id: { in: page.map(({ id }) => id) }, createdAt: { lt: cutoff } },
      });
      if (deleted.count && !await tryRecordAudit({
        event: "privacy.login_attempts_purged", tenantId: null, actor: { role: "SYSTEM" },
        meta: { mode: "purge", loginAttempts: deleted.count },
      }, tx)) throw new Error("A retenção de tentativas de login exige auditoria.");
      return deleted.count;
    });
    if (count < BATCH_SIZE) return;
  }
}

export async function scanRetentionPurges(now = new Date()) {
  const totals = { processed: 0, skipped: 0, failed: 0 };
  const approved = readRetentionApprovals();
  if (!approved) return totals;
  if (!Number.isFinite(+now)) throw new Error("Data de retenção inválida.");
  for (const policy of approved.clinics) {
    try {
      const match = await prisma.$transaction((tx) => lockRetentionApproval(tx, policy, now));
      if (!match || (policy.conversationDays &&
          !await purgeConversations(policy, now, retentionCutoff(now, policy.conversationDays)))) {
        totals.skipped++;
        continue;
      }
      if (policy.audioDays) {
        const audio = await purgeExpiredAudio(policy, now, retentionCutoff(now, policy.audioDays));
        if (audio.failed) totals.failed++;
        if (audio.skipped) {
          totals.skipped++;
          continue;
        }
      }
      totals.processed++;
    } catch {
      totals.failed++;
      logProtectedFailure("[retenção] falha ao aplicar a política da clínica");
    }
  }
  if (approved.loginAttempts) {
    try {
      await purgeLoginAttempts(retentionCutoff(now, approved.loginAttempts.days));
    } catch {
      totals.failed++;
      logProtectedFailure("[retenção] falha ao aplicar a política da plataforma");
    }
  }
  return totals;
}
