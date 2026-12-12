import { prisma } from "@/lib/prisma";

const BATCH_SIZE = 200;

type Reference = { value: string; tenantId: string; conversationId: string };
type Visit = (reference: Reference | null) => Promise<void>;
type AudioRow = {
  id: string;
  value: string | null;
  conversationId: string;
  conversation: { tenantId: string; lead: { tenantId: string } };
};

/** O expurgo e a eliminação também travam a conversa antes de retirar os vínculos. */
export async function withActiveAudioReference<T>(reference: Reference, copy: () => Promise<T>) {
  const { tenantId, conversationId, value } = reference;
  return prisma.$transaction(async (tx) => {
    const conversation = await tx.$queryRaw<{ id: string }[]>`
      SELECT c.id FROM "Conversation" c JOIN "Lead" l ON l.id = c."leadId" AND l."tenantId" = c."tenantId"
      WHERE c.id = ${conversationId} AND c."tenantId" = ${tenantId} FOR UPDATE OF c NOWAIT
    `;
    if (!conversation.length) throw new Error("A conversa do inventário foi removida.");
    const messages = await tx.$queryRaw<{ id: string }[]>`
      SELECT m.id FROM "Message" m WHERE m."conversationId" = ${conversationId} AND m."audioUrl" = ${value}
      LIMIT 1 FOR UPDATE NOWAIT
    `;
    if (!messages.length) {
      const surveys = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "SatisfactionSurvey"
        WHERE "tenantId" = ${tenantId} AND "conversationId" = ${conversationId} AND "commentAudioUrl" = ${value}
        LIMIT 1 FOR UPDATE NOWAIT
      `;
      if (!surveys.length) throw new Error("A referência do inventário foi alterada.");
    }
    return copy();
  }, { timeout: 200_000 });
}

/** Troca todas as ocorrências conferidas juntas, inclusive a pesquisa ligada à mensagem. */
export async function replaceAudioReferences(reference: Reference, expected: number, value: string) {
  const { tenantId, conversationId } = reference;
  const conversation = { tenantId, lead: { tenantId } };
  await prisma.$transaction(async (tx) => {
    const messages = await tx.message.updateMany({
      where: { conversationId, conversation, audioUrl: reference.value },
      data: { audioUrl: value },
    });
    const surveys = await tx.satisfactionSurvey.updateMany({
      where: { tenantId, conversationId, conversation, commentAudioUrl: reference.value },
      data: { commentAudioUrl: value },
    });
    if (messages.count + surveys.count !== expected) throw new Error("O inventário foi alterado durante a migração.");
  });
}

async function walk(read: (after: string) => Promise<AudioRow[]>, tenantId: string, visit: Visit) {
  let after = "";
  for (;;) {
    const rows = await read(after);
    for (const { value, conversationId, conversation } of rows) {
      await visit(value !== null && conversation.tenantId === tenantId && conversation.lead.tenantId === tenantId
        ? { value, tenantId, conversationId } : null);
    }
    if (rows.length < BATCH_SIZE) return;
    after = rows[rows.length - 1].id;
  }
}

export async function walkLegacyAudioReferences(tenantId: string, visit: Visit): Promise<void> {
  const select = {
    id: true,
    conversationId: true,
    conversation: { select: { tenantId: true, lead: { select: { tenantId: true } } } },
  } as const;
  const page = { take: BATCH_SIZE, orderBy: { id: "asc" } } as const;

  await walk(async (after) => {
    const rows = await prisma.message.findMany({
      ...page,
      where: { id: { gt: after }, conversation: { tenantId }, audioUrl: { not: null }, NOT: { audioUrl: { startsWith: "private:" } } },
      select: { ...select, audioUrl: true },
    });
    return rows.map(({ audioUrl: value, ...row }) => ({ ...row, value }));
  }, tenantId, visit);

  await walk(async (after) => {
    const rows = await prisma.satisfactionSurvey.findMany({
      ...page,
      where: { id: { gt: after }, tenantId, commentAudioUrl: { not: null }, NOT: { commentAudioUrl: { startsWith: "private:" } } },
      select: { ...select, commentAudioUrl: true },
    });
    return rows.map(({ commentAudioUrl: value, ...row }) => ({ ...row, value }));
  }, tenantId, visit);
}
