/**
 * Teste do agente dentro do onboarding (SDD, Fase 3). Roda o motor de produção
 * numa conversa `isTest`, com a agenda em simulação: nada sai pelo WhatsApp nem
 * é gravado na agenda, no Clinicorp ou no Google.
 */
import { prisma } from "@/lib/prisma";
import { getOrCreateConversation, startFreshTestConversation } from "@/modules/agent-engine/conversation";
import { resolveAgent, runAgentTurn } from "@/modules/agent-engine/orchestrator";
import { closeHandoffNotices } from "@/modules/agent-engine/handoff-notice";
import { applyProfileToAgent } from "./apply";

export const CORRECTION_ORIGIN = "correcao_teste";
export const MAX_QUESTION = 500;
export const MAX_CORRECTION = 1000;
/** Mensagens que o agente enxerga, como no atendimento real. */
const CONTEXT_SIZE = 10;
const VIEW_SIZE = 60;

export type TestMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** "O certo seria…" já ensinado para a pergunta que gerou esta resposta. */
  correction: string | null;
};

export type TestTurn =
  | { ok: true; messages: TestMessage[]; handedOff: boolean }
  | { ok: false; error: string };

/** Começa com "sandbox:" para o resto do produto reconhecer como teste. */
const testPhone = (agentId: string) => `sandbox:${agentId}:onboarding`;

const questionKey = (text: string) => text.trim().slice(0, MAX_QUESTION);

async function findTestConversation(tenantId: string, agentId: string) {
  const lead = await prisma.lead.findFirst({
    where: { tenantId, phone: testPhone(agentId), isTest: true },
    select: { conversation: { select: { id: true } } },
  });
  return lead?.conversation ?? null;
}

/** As mensagens do teste, cada resposta com a correção que a pergunta dela recebeu. */
async function readMessages(tenantId: string, conversationId: string): Promise<TestMessage[]> {
  const [rows, corrections] = await Promise.all([
    prisma.message.findMany({
      where: { conversationId, conversation: { tenantId, isTest: true }, role: { in: ["user", "assistant"] } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: VIEW_SIZE,
      select: { id: true, role: true, content: true },
    }),
    prisma.knowledgeItem.findMany({
      where: { tenantId, origin: CORRECTION_ORIGIN, active: true },
      select: { question: true, answer: true },
    }),
  ]);
  const taught = new Map(corrections.map((item) => [item.question, item.answer]));
  let question = "";
  return rows.reverse().map((row) => {
    const role = row.role === "user" ? ("user" as const) : ("assistant" as const);
    if (role === "user") question = questionKey(row.content);
    return { id: row.id, role, content: row.content, correction: role === "assistant" ? (taught.get(question) ?? null) : null };
  });
}

/** Aplica a ficha atual no agente e devolve a conversa de teste como está. */
export async function openTest(tenantId: string): Promise<{ ok: true; messages: TestMessage[] } | { ok: false; error: string }> {
  const applied = await applyProfileToAgent(tenantId);
  if (!applied.ok) return applied;
  const conversation = await findTestConversation(tenantId, applied.agentId);
  return { ok: true, messages: conversation ? await readMessages(tenantId, conversation.id) : [] };
}

/** Uma fala do "paciente" e a resposta do agente. */
export async function sendTestMessage(tenantId: string, text: string): Promise<TestTurn> {
  const agent = await resolveAgent(tenantId);
  if (!agent) return { ok: false, error: "Seu agente ainda não foi criado. Recarregue a página." };

  const { lead, conversation } = await getOrCreateConversation(tenantId, testPhone(agent.id), "Teste do onboarding", { isTest: true });
  // Se o teste anterior passou para a equipe, o agente ficou calado nesta
  // conversa. No teste não há equipe para devolver, então volta sozinho.
  await prisma.conversation.updateMany({
    where: { id: conversation.id, tenantId, isTest: true },
    data: { agentPaused: false, needsHuman: false },
  });
  await closeHandoffNotices(tenantId, conversation.id, { status: "returned" });

  // A resposta errada sai do contexto e entra a certa, senão o agente a repete.
  const history = (await readMessages(tenantId, conversation.id))
    .slice(-CONTEXT_SIZE)
    .map((m) => ({ role: m.role, content: m.correction ?? m.content }));

  const turn = await runAgentTurn({
    tenantId,
    conversationId: conversation.id,
    leadId: lead.id,
    userMessage: text,
    agentId: agent.id,
    // As mesmas escolhas do chat de teste do painel (/api/sandbox): não gasta a
    // cota do plano, responde com o agente desligado e não toca na agenda.
    skipUsageCheck: true,
    skipEnabledCheck: true,
    dryRunScheduling: true,
    historyOverride: history,
  });
  if (turn.status !== "ok") return { ok: false, error: "O agente não respondeu agora. Tente de novo em instantes." };

  const after = await prisma.conversation.findFirst({ where: { id: conversation.id, tenantId }, select: { needsHuman: true } });
  return { ok: true, messages: await readMessages(tenantId, conversation.id), handedOff: Boolean(after?.needsHuman) };
}

export async function restartTest(tenantId: string) {
  const agent = await resolveAgent(tenantId);
  if (agent) await startFreshTestConversation(tenantId, testPhone(agent.id));
}

export type CorrectionResult =
  | { ok: true; question: string; applied: boolean; warning?: string }
  | { ok: false; error: string };

/**
 * Guarda o "o certo seria…" como conhecimento do agente. A pergunta sai do
 * banco (a fala que antecedeu a resposta), não do que a tela mandar.
 */
export async function correctTestReply(tenantId: string, messageId: string, answer: string): Promise<CorrectionResult> {
  const agent = await resolveAgent(tenantId);
  const conversation = agent ? await findTestConversation(tenantId, agent.id) : null;
  if (!conversation) return { ok: false, error: "Resposta não encontrada. Recomece o teste." };

  const messages = await readMessages(tenantId, conversation.id);
  const index = messages.findIndex((m) => m.id === messageId && m.role === "assistant");
  const asked = index < 0 ? undefined : messages.slice(0, index).findLast((m) => m.role === "user");
  if (!asked) return { ok: false, error: "Resposta não encontrada. Recomece o teste." };

  const question = questionKey(asked.content);
  // Corrigir de novo a mesma pergunta troca a resposta; duas verdades confundem o agente.
  const updated = await prisma.knowledgeItem.updateMany({
    where: { tenantId, origin: CORRECTION_ORIGIN, question },
    // Volta a ser a mais nova: ao montar o agente, a mais recente vence.
    data: { answer, active: true, createdAt: new Date() },
  });
  if (!updated.count) await prisma.knowledgeItem.create({ data: { tenantId, question, answer, origin: CORRECTION_ORIGIN } });

  const applied = await applyProfileToAgent(tenantId);
  return applied.ok
    ? { ok: true, question: asked.content, applied: true }
    : { ok: true, question: asked.content, applied: false, warning: `A correção foi guardada, mas ainda não chegou ao agente: ${applied.error}` };
}

/** Sai do teste: segue para o WhatsApp (com a ficha aplicada) ou volta para a ficha. */
export async function leaveTest(tenantId: string, to: "conectando" | "coletando"): Promise<{ ok: true } | { ok: false; error: string }> {
  if (to === "conectando") {
    const applied = await applyProfileToAgent(tenantId);
    if (!applied.ok) return applied;
  }
  const moved = await prisma.onboardingSession.updateMany({ where: { tenantId, status: "testando" }, data: { status: to } });
  return moved.count ? { ok: true } : { ok: false, error: "O teste já foi encerrado. Recarregue a página." };
}
