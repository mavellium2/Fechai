/**
 * Fala simulada do teste rápido: roda o motor em conversa de teste, como o chat
 * de teste do painel e o teste do cadastro. Não existe envio aqui: o motor só
 * devolve o texto, a conversa nasce `isTest` e a agenda fica em simulação.
 */
import { getOrCreateConversation, startFreshTestConversation } from "@/modules/crm/conversation";
import { runAgentTurn } from "@/modules/agent-engine/orchestrator";
import { logProtectedFailure } from "@/lib/protected-log";
import type { QuickRun } from "./types";

/** Uma conversa de teste por agente, separada do chat de teste do painel (`sandbox:<id>`). */
const testPhone = (agentId: string) => `sandbox:${agentId}:assistente`;

export async function runSandboxTurn(tenantId: string, agentId: string, userMessage: string): Promise<QuickRun> {
  try {
    // Cada situação começa de uma conversa limpa: a anterior não influencia a resposta.
    await startFreshTestConversation(tenantId, testPhone(agentId));
    const { lead, conversation } = await getOrCreateConversation(tenantId, testPhone(agentId), "Teste do assistente", { isTest: true });
    const turn = await runAgentTurn({
      tenantId,
      conversationId: conversation.id,
      leadId: lead.id,
      userMessage,
      agentId,
      skipUsageCheck: true,
      skipEnabledCheck: true,
      dryRunScheduling: true,
    });
    return turn.status === "ok" && turn.reply.trim() ? { ok: true, reply: turn.reply.trim() } : { ok: false };
  } catch {
    logProtectedFailure("[assistente] teste rápido falhou");
    return { ok: false };
  }
}
