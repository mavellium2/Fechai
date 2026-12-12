import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { prisma } from "@/lib/prisma";
import type { Member } from "@/lib/session";
import { tryRecordAudit } from "@/modules/audit/log";
import { externalId, itemList } from "@/modules/bitrix/client";
import { workerClient } from "@/modules/bitrix/integration";
import { ORIGIN } from "@/modules/bitrix/mirror";
import { deleteEventFromGoogle } from "@/modules/scheduling/google";
import { deleteIcloudEvent } from "@/modules/scheduling/icloud";
import { sharedVoiceObjectKeys } from "@/modules/voice/shared-objects";
import { deleteVoiceObject, voiceObjectKey } from "@/modules/voice/storage";
import { erasureReviewer } from "./privacy-erasure-request";

const destination = z.discriminatedUnion("service", [
  z.object({ service: z.literal("Bunny"), conversationId: z.string(), reference: z.string() }),
  z.object({ service: z.literal("Google"), eventId: z.string(), id: z.string(), calendarId: z.string(), accountEmail: z.string() }),
  z.object({ service: z.literal("iCloud"), url: z.string(), appointmentId: z.string(), integrationId: z.string() }),
  z.object({
    service: z.literal("Bitrix24"), connectionKey: z.string(), originId: z.string(),
    kind: z.enum(["activity", "item"]), entityTypeId: z.number(), id: externalId,
  }),
]);
export type ErasureDestination = z.infer<typeof destination>;
const encryptedPayload = z.object({
  tenantId: z.string(), protocol: z.string(), decision: z.string(), tasks: z.array(destination),
});

export function erasureApproval(tenantId: string) {
  try {
    const approvals = z.array(z.object({
      tenantId: z.string().min(1), decision: z.string().regex(/^[A-Z]{2,16}-[0-9]{1,10}$/),
    }).strict()).parse(JSON.parse(process.env.LGPD_ERASURE_APPROVALS ?? "[]"));
    const matches = approvals.filter((a) => a.tenantId === tenantId);
    return matches.length === 1 ? matches[0].decision : null;
  } catch {
    return null;
  }
}

function pendingData(tenantId: string, protocol: string, decision: string, tasks: ErasureDestination[]) {
  const data = encryptedPayload.parse({ tenantId, protocol, decision, tasks });
  return {
    encrypted: tasks.length ? encryptSecret(JSON.stringify(data)) : null,
    pending: [...new Set(tasks.map((task) => task.service))],
  };
}

export async function queueErasureDelivery(
  tx: Prisma.TransactionClient, tenantId: string, protocol: string, decision: string,
  tasks: ErasureDestination[], manual: Set<string>,
) {
  const data = pendingData(tenantId, protocol, decision, tasks);
  if (tasks.length || manual.size) {
    await tx.contactErasureDelivery.create({ data: { tenantId, protocol, ...data, manual: [...manual] } });
  }
  return data.pending;
}

async function removeDestination(tenantId: string, task: ErasureDestination) {
  if (task.service === "Bunny") {
    const input = { tenantId, conversationId: task.conversationId, reference: task.reference };
    const key = voiceObjectKey(input);
    if (!key || (await sharedVoiceObjectKeys(prisma, tenantId, task.conversationId)).has(key)) return false;
    return deleteVoiceObject(input);
  }
  if (task.service === "Google") return deleteEventFromGoogle(tenantId, task.eventId, task);
  if (task.service === "iCloud") return deleteIcloudEvent(tenantId, task.url, task.appointmentId, task.integrationId);

  const shared = await prisma.bitrixSyncJob.findFirst({
    where: {
      tenantId, connectionKey: task.connectionKey,
      ...(task.kind === "activity" ? { activityId: task.id }
        : task.entityTypeId === 3 ? { contactId: task.id } : { crmEntityType: task.entityTypeId, crmId: task.id }),
    },
    select: { id: true },
  });
  if (shared) return false;
  const client = await workerClient(tenantId, task.connectionKey, "lead");
  if (!client) return false;
  // Um mesmo portal pode conter contatos criados pela clínica. Exigir tanto
  // a referência emitida pelo Fechai quanto o id gravado na sincronização.
  if (task.kind === "activity") {
    const result = await client.call("crm.activity.list", {
      filter: { ORIGINATOR_ID: ORIGIN, ORIGIN_ID: task.originId }, select: ["ID"],
    });
    const rows = z.array(z.object({ ID: externalId })).parse(result);
    if (!rows.length) return true;
    if (rows.length !== 1 || rows[0].ID !== task.id) return false;
    return await client.call("crm.activity.delete", { id: task.id }) === true;
  }
  const { entityTypeId, id } = task;
  const items = itemList.parse(await client.call("crm.item.list", {
    entityTypeId, filter: { "=originatorId": ORIGIN, "=originId": task.originId }, select: ["id"],
  })).items;
  if (!items.length) return true;
  if (items.length !== 1 || items[0].id !== id) return false;
  const result = await client.call("crm.item.delete", { entityTypeId, id });
  return result === true || (typeof result === "object" && result !== null && !Object.keys(result).length);
}

export async function processErasureDelivery(tenantId: string, member: Member, protocol: string) {
  const actor = await erasureReviewer(prisma, tenantId, member);
  const decision = erasureApproval(tenantId);
  if (!actor || !decision) return false;
  const key = { tenantId, protocol };
  const row = await prisma.contactErasureDelivery.findFirst({ where: key });
  if (!row) return false;
  if (!row.encrypted) return !row.pending.length;
  const decoded = decryptSecret(row.encrypted);
  if (!decoded) return false;
  const data = encryptedPayload.parse(JSON.parse(decoded));
  if (data.tenantId !== tenantId || data.protocol !== protocol || data.decision !== decision) return false;

  const leaseId = randomUUID();
  const claimed = await prisma.contactErasureDelivery.updateMany({
    where: { ...key, encrypted: row.encrypted, OR: [{ lockedUntil: null }, { lockedUntil: { lte: new Date() } }] },
    data: { leaseId, lockedUntil: new Date(Date.now() + 300_000) },
  });
  if (!claimed.count) return false;

  // Nenhuma conexão de banco fica presa à resposta de um provedor. Salvar
  // somente o saldo e tratar ausência confirmada como sucesso nas retomadas.
  const remaining: ErasureDestination[] = [];
  let bitrixPending = false;
  const deadline = Date.now() + 30_000;
  for (const task of data.tasks) {
    if (Date.now() >= deadline || task.service === "Bitrix24" && bitrixPending
      || !await removeDestination(tenantId, task).catch(() => false)) {
      remaining.push(task);
      // As atividades precedem negócios e contatos na fila. Preserve o vínculo
      // no portal enquanto uma atividade ainda aguarda confirmação.
      if (task.service === "Bitrix24") bitrixPending = true;
    }
  }
  const next = pendingData(tenantId, protocol, decision, remaining);
  await prisma.$transaction(async (tx) => {
    const where = { ...key, leaseId };
    const saved = remaining.length || row.manual.length
      ? await tx.contactErasureDelivery.updateMany({ where, data: { ...next, leaseId: null, lockedUntil: null } })
      : await tx.contactErasureDelivery.deleteMany({ where });
    if (!saved.count || !await tryRecordAudit({
      event: "privacy.erasure_delivery", tenantId, actor, target: { type: "ContactErasureRequest", id: protocol },
      meta: { removed: data.tasks.length - remaining.length, remaining: remaining.length, pending: next.pending, manual: row.manual },
    }, tx)) throw new Error("Não foi possível registrar o resultado da remoção.");
  });
  return !remaining.length;
}

export async function confirmManualErasure(tenantId: string, member: Member, protocol: string) {
  return prisma.$transaction(async (tx) => {
    const actor = await erasureReviewer(tx, tenantId, member);
    if (!actor) return false;
    const row = await tx.contactErasureDelivery.findFirst({ where: { tenantId, protocol }, select: { manual: true } });
    if (!row?.manual.length) return false;
    const removed = await tx.contactErasureDelivery.deleteMany({ where: { tenantId, protocol, encrypted: null, leaseId: null } });
    if (!removed.count) return false;
    if (!await tryRecordAudit({
      event: "privacy.erasure_delivery", tenantId, actor, target: { type: "ContactErasureRequest", id: protocol },
      meta: { confirmedManually: row.manual },
    }, tx)) throw new Error("Não foi possível registrar a confirmação.");
    return true;
  });
}
