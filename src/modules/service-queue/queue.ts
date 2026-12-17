import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { dayKeyInZone, parseLocalDateTime } from "@/modules/scheduling/time";
import { CRM_TIME_ZONE } from "@/modules/crm/board-filters";
import { memberLabel } from "@/modules/team/members";
import type { ServiceSituation } from "./situation";

export const QUEUE_COLUMN_SIZE = 50;
/** A coluna da IA mostra quem escreveu há pouco; a base inteira fica na lista. */
export const QUEUE_AI_HOURS = 24;
/** Teto da leitura de quem espera, que é ordenada pela espera depois de lida. */
const WAITING_READ_LIMIT = 300;

export type QueueCard = {
  id: string;
  leadId: string;
  name: string;
  preview: string | null;
  /** Desde quando espera a equipe; null se não há registro do transbordo. */
  waitingSince: Date | null;
  unanswered: boolean;
  attendant: { userId: string; name: string } | null;
  lastActivityAt: Date;
  closedAt: Date | null;
};

export type QueueColumn = { key: ServiceSituation; total: number; cards: QueueCard[] };

export function queueColumnWhere(key: ServiceSituation, now: Date): Prisma.ConversationWhereInput {
  const free = { assignedUserId: null, needsHuman: false };
  if (key === "waiting") return { assignedUserId: null, needsHuman: true };
  if (key === "human") return { OR: [{ assignedUserId: { not: null } }, { ...free, agentPaused: true }] };
  if (key === "closed") {
    const today = parseLocalDateTime(dayKeyInZone(now, CRM_TIME_ZONE), "00:00", CRM_TIME_ZONE) ?? now;
    return { ...free, agentPaused: false, closedAt: { gte: today } };
  }
  return { ...free, agentPaused: false, closedAt: null, lastInboundAt: { gte: new Date(now.getTime() - QUEUE_AI_HOURS * 3_600_000) } };
}

function cardSelect(tenantId: string) {
  return {
    id: true, leadId: true, assignedUserId: true, closedAt: true, updatedAt: true, lastInboundAt: true,
    lead: { select: { name: true, phone: true } },
    messages: { where: { role: { in: ["user", "assistant"] } }, orderBy: { createdAt: "desc" }, take: 1, select: { content: true, createdAt: true } },
    handoffNotices: { where: { tenantId, status: "waiting" }, orderBy: { createdAt: "asc" }, take: 1, select: { createdAt: true, trigger: true } },
  } satisfies Prisma.ConversationSelect;
}

/** As quatro colunas, no recorte de unidade de quem está olhando. Nada aqui grava. */
export async function loadServiceQueue({ tenantId, unitScope, now = new Date() }: {
  tenantId: string; unitScope: Prisma.ConversationWhereInput; now?: Date;
}): Promise<QueueColumn[]> {
  const keys: ServiceSituation[] = ["ai", "waiting", "human", "closed"];
  const read = await Promise.all(keys.map(async (key) => {
    const where: Prisma.ConversationWhereInput = { tenantId, isTest: false, AND: [unitScope, queueColumnWhere(key, now)] };
    const [total, rows] = await Promise.all([
      prisma.conversation.count({ where }),
      prisma.conversation.findMany({
        where,
        orderBy: key === "closed" ? { closedAt: "desc" } : key === "waiting" ? { updatedAt: "asc" } : { updatedAt: "desc" },
        take: key === "waiting" ? WAITING_READ_LIMIT : QUEUE_COLUMN_SIZE,
        select: cardSelect(tenantId),
      }),
    ]);
    return { key, total, rows };
  }));

  const ids = [...new Set(read.flatMap(({ rows }) => rows.flatMap((row) => row.assignedUserId ?? [])))];
  const users = ids.length
    ? await prisma.user.findMany({ where: { tenantId, id: { in: ids } }, select: { id: true, name: true, email: true } })
    : [];
  const names = new Map(users.map((user) => [user.id, memberLabel(user)]));

  return read.map(({ key, total, rows }) => {
    const cards: QueueCard[] = rows.map((row) => ({
      id: row.id,
      leadId: row.leadId,
      name: row.lead.name?.trim() || row.lead.phone,
      preview: row.messages[0]?.content ?? null,
      waitingSince: key === "waiting" ? row.handoffNotices[0]?.createdAt ?? null : null,
      unanswered: key === "waiting" && row.handoffNotices[0]?.trigger === "unanswered",
      attendant: row.assignedUserId ? { userId: row.assignedUserId, name: names.get(row.assignedUserId) ?? "Pessoa da equipe" } : null,
      lastActivityAt: row.messages[0]?.createdAt ?? row.lastInboundAt ?? row.updatedAt,
      closedAt: row.closedAt,
    }));
    if (key !== "waiting") return { key, total, cards };
    // Quem espera há mais tempo primeiro; sem registro vai para o fim.
    cards.sort((a, b) => (a.waitingSince?.getTime() ?? Infinity) - (b.waitingSince?.getTime() ?? Infinity));
    return { key, total, cards: cards.slice(0, QUEUE_COLUMN_SIZE) };
  });
}
