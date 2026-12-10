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
