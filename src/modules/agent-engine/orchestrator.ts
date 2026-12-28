import { prisma } from "@/lib/prisma";
import { getUsableChain, isAiError, type AiError, type LlmMessage } from "@/modules/ai";
import { getUsageSummary } from "@/modules/billing/usage";
import { findLeadCampaign, type LeadCampaign } from "@/modules/campaigns/active";
import { campaignAgentFor } from "@/modules/campaigns/agent-routing";
import { attributeByKeyword } from "@/modules/campaigns/attribution";
import { moveLeadToStage } from "@/modules/crm/automatic-stage";
import { resolveAgent } from "./agent-resolver";
import { appendMessage } from "@/modules/crm/conversation";
import { maybeAppendHolidayPhrase } from "./holiday-phrase-turn";
import { withRecessNotice } from "./recess-notice";
import { removeNumberedMenu } from "./natural-conversation";
import { sanitizeUnresolvedPlaceholders } from "./reply-sanitizer";
import { newLoopState, runToolLoop, type LoopOutcome, type LoopState } from "./tool-loop";
import { hasToolMarkup } from "./tool-markup";
import type { ToolContext } from "./tools";
import { loadTurnContext, turnToolSchemas, type TurnContext, type TurnScope } from "./turn-context";
import { buildSystemPrompt, personaPromptOf } from "./turn-prompt";
import type { AgentTurn, AgentTurnInput, TurnStatus } from "./turn-types";
import { loadConversationVariables } from "@/modules/crm/variables";
import { supersededAfterSettling, supersededNow } from "./turn-guards";
import { isInstagramPhone } from "@/modules/instagram/identity";
import { recordTurnIntelligenceUsage } from "./usage-metrics";

export { resolveAgent } from "./agent-resolver";
export type { AgentTurn, TurnStatus } from "./turn-types";

const silent = (status: TurnStatus, toolsUsed: string[] = []): AgentTurn => ({ reply: "", toolsUsed, status });

async function assertSandboxContext(input: AgentTurnInput): Promise<void> {
  const { tenantId, conversationId, leadId } = input;
  // Overrides/inspection are restricted in the engine too, not just at the HTTP boundary.
  if (input.simulationTime && !input.simulationDate) throw new Error("Sandbox context requires a date");
  if (input.sandboxDraft || input.inspect || input.historyOverride || input.simulationDate) {
    const test = await prisma.conversation.findFirst({ where: { id: conversationId, tenantId, isTest: true, leadId }, select: { id: true } });
    if (!test || !input.dryRunScheduling) throw new Error("Sandbox context required");
  }
}

/** Registra a fala do contato, ou confere a que já estava registrada (retomada). */
async function recordIncomingMessage(input: AgentTurnInput): Promise<string | undefined> {
  const { conversationId, userMessage } = input;
  if (input.existingUserMessageId) {
    const existing = await prisma.message.findFirst({
      where: { id: input.existingUserMessageId, conversationId, role: "user" },
      select: { content: true },
    });
    if (existing?.content !== userMessage) throw new Error("Mensagem pendente mudou durante a retomada.");
    return input.existingUserMessageId;
  }
  if (input.incomingAudioUrl || input.incomingMessageKeyId || input.incomingAudioSeconds != null) {
    return (await appendMessage(conversationId, "user", userMessage, undefined, input.incomingMessageKeyId, input.incomingAudioUrl,
      input.incomingAudioSeconds, input.whatsappInbound))?.id;
  }
  return (await appendMessage(conversationId, "user", userMessage))?.id;
}

type Attention = { input: AgentTurnInput; isTest: boolean; incomingMessageId: string | undefined };

/** Sobe a conversa para "precisa de você". Com `required`, a falha ao marcar sobe para quem chamou. */
async function requestTeamAttention({ input, isTest, incomingMessageId }: Attention, required = false): Promise<void> {
  const { tenantId, conversationId, leadId } = input;
  const at = new Date();
  const marked = await prisma.conversation
    .update({ where: { tenantId, id: conversationId }, data: { needsHuman: true } })
    .catch((error) => {
      if (required) throw error;
      return null;
    });
  if (marked && !isTest && !input.dryRunScheduling) {
    await moveLeadToStage(tenantId, leadId, "waiting_human", "system", { reason: "handoff", conversationId, key: incomingMessageId, at });
  }
}

/** O agente do turno e a campanha em vigor para o lead. */
async function chooseAgent(input: AgentTurnInput, isTest: boolean) {
  const { tenantId, leadId } = input;
  // Campanha em vigor para o lead: as regras dela entram no prompt e nas
  // ferramentas de agenda, e o agente da campanha (quando há um) atende no
  // lugar do de sempre — só enquanto ela vale. Falha de leitura não derruba o
  // turno; a trava do backend (`createAppointment`) continua valendo.
  const leadCampaign: LeadCampaign | null | undefined = await findLeadCampaign(tenantId, leadId).catch(() => {
    console.error("[orchestrator] campanha do lead indisponível");
    return undefined;
  });
  // O chat de teste escolhe o agente que quer testar: a campanha não troca.
  const campaignAgentId = !isTest ? await campaignAgentFor(tenantId, leadCampaign) : null;
  const agent = await resolveAgent(tenantId, campaignAgentId ?? input.agentId);
  return { agent, leadCampaign, campaignAgentId };
}

async function assignConversationAgent(input: AgentTurnInput, owner: string | null): Promise<void> {
  if (!owner) return;
  await prisma.conversation
    .updateMany({ where: { tenantId: input.tenantId, id: input.conversationId, agentId: null }, data: { agentId: owner } })
    .catch(() => {});
}

async function handOverInvalidReply(attention: Attention, turn: TurnContext, toolsUsed: string[]): Promise<AgentTurn> {
  await requestTeamAttention(attention, true);
  const { reply, recessTemplate } = await withRecessNotice(attention.input, turn,
    "Não consegui concluir sua solicitação com segurança. A equipe precisa conferir antes de confirmar.");
  const msg = await appendMessage(attention.input.conversationId, "assistant", reply, "agent");
  return { reply, toolsUsed, status: "ok", replyMessageId: msg.id, recessTemplate };
}

/** Nenhum provedor respondeu: decide entre calar, avisar o contato e escalar. */
async function handleProviderFailure(err: AiError, attention: Attention, turn: TurnContext, { llm, toolsUsed }: LoopState): Promise<AgentTurn> {
  const { code } = err;
  // `llm` fica null quando NENHUM degrau da cadeia respondeu — o erro é da
  // cadeia inteira, não de um provedor específico.
  console.error("[orchestrator] IA indisponível", code, llm?.provider);

  // Cota do provedor esgotada (ex.: limite diário de tokens): o cliente não
  // recebe NENHUMA mensagem sobre o limite — só a conversa sobe como
  // "precisa de você" e um humano assume. Nada é registrado no histórico.
  if (code === "quota_exceeded") {
    await requestTeamAttention(attention);
    return silent("limit_reached", toolsUsed);
  }

  // Erro de configuração (credencial) ou problema pontual: o lead recebe uma
  // resposta clara e a conversa é escalada em vez de morrer em silêncio.
  // A mensagem genérica promete "já avisei a equipe": sem subir a conversa,
  // ninguém ficava sabendo. Só o limite de requisições fica fora, que passa.
  const escalate = code !== "rate_limit";
  if (escalate) {
    await requestTeamAttention(attention);
  }
  const { reply, recessTemplate } = await withRecessNotice(attention.input, turn, err.userMessage);
  const replyMsg = await appendMessage(attention.input.conversationId, "assistant", reply, "agent");
  return { reply, toolsUsed, status: "ok", replyMessageId: replyMsg.id, recessTemplate };
}

/** Confere a resposta, grava no histórico e devolve o turno. */
async function finishTurn(
  scope: TurnScope,
  turn: TurnContext,
  ctx: ToolContext,
  { toolsUsed, retried, recoveringSchedule }: LoopState,
  content: string,
): Promise<AgentTurn | null> {
  const { input } = scope;
  const { tenantId, conversationId, leadId } = input;
  // A tool pode ter aprendido um valor neste mesmo turno. Releia antes de
  // substituir tokens; ausentes somem em vez de chegar como {{nome}}.
  const latestVariableValues = await loadConversationVariables(tenantId, conversationId).catch(() => turn.variableValues);
  const resolvedReply = sanitizeUnresolvedPlaceholders(content, latestVariableValues);
  const sanitizedReply = removeNumberedMenu(resolvedReply);
  if (hasToolMarkup(sanitizedReply) || (retried && !sanitizedReply.trim())
    || (recoveringSchedule && !ctx.rescheduleConfirmed)) return null;
  if (!input.dryRunScheduling && toolsUsed.includes("reschedule_meeting") && !ctx.rescheduleConfirmed) {
    // Uma nova proposta de horário ainda não conclui a troca. O worker
    // respeita needsHuman e não dispara a esteira genérica nessa situação.
    return null;
  }
  if (resolvedReply !== content.trim()) {
    console.warn("[orchestrator] variável de template removida da resposta da IA");
  }
  const withRecess = await withRecessNotice(input, turn, sanitizedReply || "Certo!");
  const { recessTemplate } = withRecess;
  const finalReply = await maybeAppendHolidayPhrase({ input, reply: withRecess.reply, toolsUsed,
    appointmentConfirmedThisTurn: toolsUsed.includes("schedule_meeting") || Boolean(ctx.rescheduleConfirmed) });
  const replyMsg = await appendMessage(conversationId, "assistant", finalReply, "agent");
  if (!input.dryRunScheduling) {
    await moveLeadToStage(tenantId, leadId, "ai", "ai", { reason: "agent_reply", conversationId, key: replyMsg.id, at: replyMsg.createdAt });
  }
  await recordTurnIntelligenceUsage({
    tenantId,
    agentId: scope.agent.id,
    isTest: scope.isTest,
    dryRun: input.dryRunScheduling,
    retrievedDocumentIds: (turn.retrieved?.sources ?? []).filter((s) => !s.draft).map((s) => s.documentId),
    toolsUsed,
  });
  return { reply: finalReply, toolsUsed, status: "ok", replyMessageId: replyMsg.id, recessTemplate,
    ...(ctx.outgoingMedia?.length ? { media: ctx.outgoingMedia } : {}),
    ...(input.inspect ? { inspection: { sources: turn.retrieved?.sources ?? [], searched: turn.retrieved?.searched ?? false, instructions: personaPromptOf(scope), tools: toolsUsed } } : {}) };
}

// Monta o contexto (persona + RAG + histórico), roda o loop de function calling
// e persiste as mensagens. Retorna a resposta final do agente.
type Hold = { silent: AgentTurn } | { isTest: boolean; phone: string | null | undefined };

/**
 * Humano assumiu a conversa (respondeu pelo painel) ou o contato já é paciente da casa:
 * a mensagem fica registrada e a IA não responde. Checa antes de montar contexto, porque
 * não vale montar nada para um turno sem resposta.
 */
async function checkConversation(input: AgentTurnInput): Promise<Hold> {
  const { tenantId, conversationId } = input;
  const found = await prisma.conversation.findUnique({
    where: { tenantId, id: conversationId },
    select: { agentPaused: true, isTest: true, lead: { select: { patientSince: true, phone: true } } },
  });
  if (found?.agentPaused) return { silent: silent("human_handling") };
  // Paciente da casa (confirmação de clínico geral): o agente de agendamento não
  // atende quem já é paciente. A resposta vai para a equipe (Precisa de você),
  // sem mexer na etapa do CRM, onde ele não aparece.
  if (found?.lead?.patientSince) {
    await prisma.conversation.update({ where: { tenantId, id: conversationId }, data: { needsHuman: true, agentPaused: true } }).catch(() => null);
    return { silent: silent("patient") };
  }
  return { isTest: Boolean(found?.isTest), phone: found?.lead?.phone };
}

export async function runAgentTurn(input: AgentTurnInput): Promise<AgentTurn> {
  const { tenantId, conversationId, leadId, userMessage } = input;
  await assertSandboxContext(input);
  const incomingMessageId = await recordIncomingMessage(input);

  // Palavra-chave da campanha na mensagem inicial: o lead entra na campanha
  // antes de o agente responder (e mesmo com o agente pausado). Nunca lança.
  if (!input.historyOverride) {
    await attributeByKeyword({ tenantId, leadId, conversationId, message: userMessage });
  }

  const hold = await checkConversation(input);
  if ("silent" in hold) return hold.silent;
  const { isTest, phone } = hold;
  const attention: Attention = { input, isTest, incomingMessageId };

  // Cota de mensagens do mês esgotada, ou teste grátis expirado (e não é o
  // sandbox): a mensagem do contato já ficou registrada, a conversa é marcada
  // para o dono responder, e a IA não fala mais nada — o enforcement dos
  // planos (ver billing/usage.ts). Uma checagem só: `atLimit` já cobre as duas
  // travas, e a cota conta respostas da IA, que é o que de fato custa.
  if (!input.skipUsageCheck && (await getUsageSummary(tenantId)).atLimit) {
    await requestTeamAttention(attention);
    return silent("limit_reached");
  }

  const { agent, leadCampaign, campaignAgentId } = await chooseAgent(input, isTest);
  if (!agent) {
    await requestTeamAttention(attention);
    return silent("no_agent");
  }

  // Agente desligado: a mensagem do contato já ficou registrada, e a conversa
  // sobe para "precisa de você" — desligar o agente pausa a resposta
  // automática, não o atendimento. Sem essa marcação, mensagens recebidas com
  // o agente desligado sumiriam no meio da lista sem nenhum sinal.
  //
  // O chat de teste é a exceção (`skipEnabledCheck`): quem desligou o agente
  // costuma ter desligado para mexer nele, e um sandbox mudo obrigava a
  // religar (voltando a atender cliente de verdade) só para conferir a
  // mudança. Mesma lógica do `skipUsageCheck` acima.
  if (!agent.enabled && !input.skipEnabledCheck) {
    await requestTeamAttention(attention);
    return silent("agent_off");
  }

  // Mensagens em sequência: espera o contato terminar e deixa a resposta para a mais nova.
  if (await supersededAfterSettling(input, incomingMessageId)) return silent("superseded");

  // Registra quem atendeu — /conversas mostra isso, e sem o vínculo não há
  // como saber depois qual agente respondeu o quê.
  // O agente da campanha não vira o dono da conversa: terminada a campanha, o
  // lead volta ao de sempre (o original de onde a cópia saiu, ou o principal).
  const owner = campaignAgentId ? leadCampaign?.campaign.baseAgentId ?? null : agent.id;
  await assignConversationAgent(input, owner);

  // Direct do Instagram: só texto. Sem arquivo da campanha, áudio, PDF nem telefone.
  const scope: TurnScope = { input, agent, isTest, leadCampaign, viaInstagram: isInstagramPhone(phone) };
  const turn = await loadTurnContext(scope);
  const systemPrompt = buildSystemPrompt(scope, turn);
  const messages: LlmMessage[] = [
    { role: "system", content: systemPrompt },
    ...turn.history.filter(m => m.role !== "assistant" || !hasToolMarkup(m.content))
      .map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
  ];

  const toolSchemas = turnToolSchemas(turn, leadCampaign);
  const ctx: ToolContext = {
    recoveredFromId: turn.recovery?.id,
    simulationNow: input.simulationDate ? turn.now : undefined,
    recess: turn.recess,
    tenantId, conversationId, leadId, incomingMessageId, agentId: agent.id, dryRun: input.dryRunScheduling, campaign: leadCampaign,
  };
  // A cadeia de fallback vem do painel (/admin/configuracoes/modelos-de-ia): o admin monta a ordem e
  // aponta cada degrau para uma credencial. Sem nada cadastrado, cai no padrão
  // do código (modelo ativo → Grok → Groq). Resolvida UMA vez por turno, já
  // sem os degraus em quarentena.
  const chain = await getUsableChain();
  const state = newLoopState();
  let outcome: LoopOutcome;
  try {
    outcome = await runToolLoop({ systemPrompt, messages, toolSchemas, chain, ctx }, state);
  } catch (err) {
    if (state.retried || (state.toolsUsed.includes("reschedule_meeting") && !ctx.rescheduleConfirmed)) {
      return handOverInvalidReply(attention, turn, state.toolsUsed);
    }
    if (!isAiError(err)) throw err;
    return handleProviderFailure(err, attention, turn, state);
  }
  // Escreveu de novo durante a geração: esta resposta já nasceu velha.
  if (await supersededNow(input, incomingMessageId)) return silent("superseded", state.toolsUsed);
  const finished = outcome.kind === "reply" ? await finishTurn(scope, turn, ctx, state, outcome.content) : null;
  return finished ?? handOverInvalidReply(attention, turn, state.toolsUsed);
}
