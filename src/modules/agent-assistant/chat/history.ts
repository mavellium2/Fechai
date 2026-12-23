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

const TITLE_MAX = 60;

/** Título da conversa: a primeira fala do cliente, numa linha só. */
export function titleFrom(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX - 1).trimEnd()}…` : line;
}

/** Marca a conversa como mexida agora e, na primeira fala do cliente, dá o título. */
async function touchConversation(actor: Actor, firstUserText: string | null): Promise<void> {
  const where = { id: actor.conversationId, tenantId: actor.tenantId, agentId: actor.agentId };
  if (firstUserText) await prisma.assistantConversation.updateMany({ where: { ...where, title: "" }, data: { title: titleFrom(firstUserText) } });
  await prisma.assistantConversation.updateMany({ where, data: { updatedAt: new Date() } });
}

export const prismaHistory: HistoryStore = {
  async load(actor, limit = HISTORY_LIMIT) {
    const rows = await prisma.assistantMessage.findMany({
      where: { tenantId: actor.tenantId, agentId: actor.agentId, ...(actor.conversationId ? { conversationId: actor.conversationId } : {}) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit,
      select,
    });
    return rows.reverse().map(toEntry);
  },
  async save(actor, role, content, changeId) {
    const row = await prisma.assistantMessage.create({
      data: {
        tenantId: actor.tenantId, agentId: actor.agentId, userId: actor.userId, role, content,
        changeId: changeId ?? null, conversationId: actor.conversationId ?? null,
      },
      select,
    });
    if (actor.conversationId) await touchConversation(actor, role === "user" ? content : null);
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
