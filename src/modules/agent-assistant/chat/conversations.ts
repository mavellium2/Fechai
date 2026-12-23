/** Várias conversas por agente no chat "Ajustar conversando". Toda consulta filtra por conta e agente. */
import { prisma } from "@/lib/prisma";
import type { Actor } from "../types";

export type ConversationSummary = { id: string; title: string; updatedAt: Date };

export const LEGACY_TITLE = "Conversa anterior";
const LIST_LIMIT = 50;

const select = { id: true, title: true, updatedAt: true } as const;
const scope = (actor: Actor) => ({ tenantId: actor.tenantId, agentId: actor.agentId });

/**
 * Quem já conversava antes das várias conversas tem mensagens sem conversa:
 * viram uma só, "Conversa anterior", na primeira vez que a lista é lida.
 */
async function adoptLegacyMessages(actor: Actor): Promise<void> {
  if ((await prisma.assistantConversation.count({ where: scope(actor) })) > 0) return;
  const orphans = await prisma.assistantMessage.findFirst({ where: { ...scope(actor), conversationId: null }, select: { id: true } });
  if (!orphans) return;
  const conversation = await prisma.assistantConversation.create({
    data: { ...scope(actor), userId: actor.userId, title: LEGACY_TITLE },
    select: { id: true },
  });
  await prisma.assistantMessage.updateMany({ where: { ...scope(actor), conversationId: null }, data: { conversationId: conversation.id } });
}

/** Mais recentes primeiro. */
export async function listConversations(actor: Actor): Promise<ConversationSummary[]> {
  await adoptLegacyMessages(actor);
  return prisma.assistantConversation.findMany({ where: scope(actor), orderBy: [{ updatedAt: "desc" }, { id: "desc" }], take: LIST_LIMIT, select });
}

export function createConversation(actor: Actor): Promise<ConversationSummary> {
  return prisma.assistantConversation.create({ data: { ...scope(actor), userId: actor.userId }, select });
}

/** A conversa é deste agente e desta conta? */
export async function ownsConversation(actor: Actor, id: string): Promise<boolean> {
  return (await prisma.assistantConversation.findFirst({ where: { id, ...scope(actor) }, select: { id: true } })) !== null;
}

/** Apaga a conversa e as mensagens dela. As mudanças já aplicadas continuam no histórico do agente. */
export async function deleteConversation(actor: Actor, id: string): Promise<boolean> {
  const result = await prisma.assistantConversation.deleteMany({ where: { id, ...scope(actor) } });
  return result.count === 1;
}
