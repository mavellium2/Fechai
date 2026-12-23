/** Histórico do chat do assistente: uma conversa por agente, sempre filtrada pela conta. */
import { prisma } from "@/lib/prisma";
import type { Actor } from "../types";

export type ChatRole = "user" | "assistant";

export type ChatEntry = {
  id: string;
  role: ChatRole;
  content: string;
  /** Proposta mostrada junto desta mensagem, quando houver. */
  changeId: string | null;
  createdAt: Date;
};

/** Mensagens do cliente por agente em 24 horas (sem cota do plano nesta fase). */
export const DAILY_MESSAGE_LIMIT = 100;
/** Quantas mensagens a tela e o modelo enxergam. */
export const HISTORY_LIMIT = 30;

export type HistoryStore = {
  load(actor: Actor, limit?: number): Promise<ChatEntry[]>;
  save(actor: Actor, role: ChatRole, content: string, changeId?: string | null): Promise<ChatEntry>;
  countUserMessagesToday(actor: Actor): Promise<number>;
};

const select = { id: true, role: true, content: true, changeId: true, createdAt: true } as const;

const toEntry = (row: { id: string; role: string; content: string; changeId: string | null; createdAt: Date }): ChatEntry => ({
  ...row,
  role: row.role === "assistant" ? "assistant" : "user",
});

export const prismaHistory: HistoryStore = {
  async load(actor, limit = HISTORY_LIMIT) {
    const rows = await prisma.assistantMessage.findMany({
      where: { tenantId: actor.tenantId, agentId: actor.agentId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit,
      select,
    });
    return rows.reverse().map(toEntry);
  },
  async save(actor, role, content, changeId) {
    const row = await prisma.assistantMessage.create({
      data: { tenantId: actor.tenantId, agentId: actor.agentId, userId: actor.userId, role, content, changeId: changeId ?? null },
      select,
    });
    return toEntry(row);
  },
  countUserMessagesToday(actor) {
    return prisma.assistantMessage.count({
      where: {
        tenantId: actor.tenantId,
        agentId: actor.agentId,
        role: "user",
        createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      },
    });
  },
};
