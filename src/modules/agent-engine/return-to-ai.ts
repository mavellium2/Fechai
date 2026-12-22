import { prisma } from "@/lib/prisma";
import { openHandoffNotice } from "@/modules/crm/handoff-notice";
import { returnConversationToAi } from "@/modules/crm/handoff-panel";

/**
 * Devolver e já responder a mensagem que ficou pendente. Se a resposta falhar,
 * a conversa volta a pedir alguém da equipe, para não ficar sem ninguém.
 */
export async function returnToAiAndReply(input: {
  tenantId: string; conversationId: string; actorUserId: string | null; via?: "panel" | "group" | "auto"; actorPhone?: string | null;
}) {
  const result = await returnConversationToAi(input);
  if (result.status !== "returned") return result;
  const recovery = await replyPendingAfterReturn(input.tenantId, input.conversationId, result.agentId);
  return { status: "returned" as const, recovery };
}

/**
 * Depois de devolver, a IA responde a mensagem do contato que ficou pendente.
 * Se falhar, a conversa volta a pedir alguém da equipe, com uma espera nova.
 */
export async function replyPendingAfterReturn(tenantId: string, conversationId: string, agentId: string) {
  const { recoverPendingAgentReply } = await import("@/modules/agent-engine/recover-pending");
  const recovery = await recoverPendingAgentReply(tenantId, conversationId, agentId);
  if (recovery.status === "failed") {
    await prisma.conversation.updateMany({ where: { id: conversationId, tenantId }, data: { needsHuman: true } });
    // Volta a "precisa de você" com uma espera aberta, como qualquer transbordo.
    await openHandoffNotice({ tenantId, conversationId, trigger: "agent", reason: "A IA não conseguiu responder depois da devolução" });
  }
  return recovery;
}
