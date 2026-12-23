import { prisma } from "@/lib/prisma";
import type { LeadCampaign } from "@/modules/campaigns/active";
import { campaignHandoffSchema, sendCampaignMediaSchema } from "@/modules/agent-engine/campaign-tools";
import { restrictsSchedule } from "@/modules/campaigns/rules";
import { parseScheduleConfig, scheduleSystemContext } from "@/modules/scheduling/config";
import { dayKeyInZone, parseLocalDateTime } from "@/lib/time";
import { reasonTool, recoveryTurn } from "@/modules/crm/no-show-turn";
import type { ResolvedAgent } from "./agent-resolver";
import { getRecentMessages } from "@/modules/crm/conversation";
import { parseHandoffConfig } from "@/modules/crm/handoff-config";
import { autoReturnTurnInstruction } from "@/modules/crm/handoff-notice";
import { retrieveContext } from "./knowledge-context";
import { leadAppointmentsContext } from "./scheduling-tools";
import { RECESSES_KEY, isBookingTool, recessBook, recessPolicy } from "./recesses";
import { conversationTimeContext } from "./time-context";
import { getToolSchemas } from "./tools";
import type { AgentTurnInput } from "./turn-types";
import { logProtectedFailure } from "@/lib/protected-log";
import { getBusinessFacts } from "@/modules/business-profile/service";
import { getProfile } from "@/modules/agent-profile/service";
import { renderCompanyFacts, quotePriceRuleOf, briefPriceRule, type QuotePriceRule } from "./company-facts";
import { agentBriefService } from "@/modules/agent-brief/service";
import { loadConversationVariables, loadEditedVariableKeys, parseVariableDefinitions } from "@/modules/crm/variables";

/** Quem atende o turno e em que condições, já decidido por `runAgentTurn`. */
export type TurnScope = {
  input: AgentTurnInput;
  agent: ResolvedAgent;
  isTest: boolean;
  /** `undefined` = não foi possível ler; `null` = sem campanha. */
  leadCampaign: LeadCampaign | null | undefined;
  /** O contato fala pelo Direct do Instagram: só texto, sem telefone nem arquivos. */
  viaInstagram?: boolean;
};

export type TurnContext = Awaited<ReturnType<typeof loadTurnContext>>;

/** O "agora" do turno: o relógio de verdade ou a data escolhida no chat de teste. */
function turnNow({ simulationDate, simulationTime }: AgentTurnInput, timezone: string): Date {
  const now = simulationDate ? parseLocalDateTime(simulationDate, simulationTime ?? "09:00", timezone) : new Date();
  if (!now || (simulationDate && dayKeyInZone(now, timezone) !== simulationDate)) throw new Error("Invalid sandbox date");
  return now;
}

/**
 * Regra de preço do turno: a do agente (B5 da ficha) quando existe; senão a da
 * ficha da conta. Se nenhuma puder ser lida, o valor não vai (lado seguro).
 * Nunca derruba o turno.
 */
async function priceRuleFor(tenantId: string, agentId: string): Promise<QuotePriceRule> {
  const fromBrief = await agentBriefService.getBrief(tenantId, agentId)
    .then((brief) => (brief.pricePolicy.state === "vazio" || brief.pricePolicy.state === "pulado" ? null : briefPriceRule(brief.pricePolicy.value)), () => null);
  if (fromBrief) return fromBrief;
  return getProfile(tenantId).then((p) => quotePriceRuleOf(p.values.canQuotePrice), () => quotePriceRuleOf(null));
}

/**
 * Camada 4 do prompt: os fatos do Perfil da conta, já em texto. Falha de leitura
 * nunca derruba o turno: segue sem o bloco (e o bloco antigo da persona vale).
 */
async function loadCompanyFacts(tenantId: string, agentId: string, timezone: string): Promise<string> {
  try {
    const facts = await getBusinessFacts(tenantId);
    const empty = !facts.address && !facts.services.length && !facts.payment.length && !facts.insurances.length && !Object.keys(facts.businessHours).length;
    if (empty) return "";
    const canQuotePrice = await priceRuleFor(tenantId, agentId);
    return renderCompanyFacts(facts, { canQuotePrice, timezone });
  } catch {
    logProtectedFailure("[orchestrator] fatos da empresa indisponíveis");
    return "";
  }
}

/** Carrega o que o prompt e as ferramentas precisam. Só lê. */
export async function loadTurnContext({ input, agent, isTest, leadCampaign, viaInstagram }: TurnScope) {
  const { tenantId, conversationId, leadId, userMessage } = input;
  const [settings, history] = await Promise.all([
    prisma.tenantAction.findMany({
      where: { tenantId, agentId: agent.id, OR: [
        { enabled: true }, { key: { in: [RECESSES_KEY, "schedule_meeting"] } },
      ] },
      select: { key: true, config: true, enabled: true },
    }),
    input.historyOverride ? Promise.resolve([...input.historyOverride.map(message => ({ ...message, createdAt: new Date() })), { role: "user", content: userMessage, createdAt: new Date() }]) : getRecentMessages(conversationId, 10),
  ]);

  const retrieved = await retrieveContext(tenantId, agent.id, userMessage, input.sandboxDraft);

  // Expediente e data de hoje entram no prompt quando o agendamento está
  // ligado: sem isso o LLM não tem como saber que dia é hoje nem o horário de
  // atendimento, e propunha horários que a tool depois recusava.
  const actions = settings.filter((a) => a.enabled && a.key !== RECESSES_KEY);
  const scheduling = settings.find((a) => a.key === "schedule_meeting");
  const calendar = parseScheduleConfig(scheduling?.config);
  const scheduleConfig = scheduling?.enabled ? calendar : undefined;
  // Um só "agora" por turno: data de hoje, dia relativo das consultas e a
  // fronteira de dias do histórico precisam concordar entre si.
  const now = turnNow(input, calendar.timezone);
  const companyFacts = await loadCompanyFacts(tenantId, agent.id, calendar.timezone);
  const savedRecesses = settings.find((a) => a.key === RECESSES_KEY);
  const recess = recessPolicy(savedRecesses ? recessBook.parse(savedRecesses.config).items : [],
    dayKeyInZone(now, calendar.timezone));
  const scheduleContext = scheduleConfig && !recess.paused
    ? scheduleSystemContext(scheduleConfig, now)
    : "";
  // Vai sempre, com ou sem agendamento: "amanhã" copiado de uma mensagem de
  // ontem é erro em qualquer conversa (ver `time-context.ts`).
  const timeContext = conversationTimeContext({
    now,
    timeZone: calendar.timezone,
    history: input.simulationDate ? history.map((message) => ({ ...message, createdAt: now })) : history,
  });
  const appointmentsContext = scheduleConfig?.recognizeExisting
    ? await leadAppointmentsContext({ tenantId, leadId }, scheduleConfig, now).catch(() => {
        console.error("[orchestrator] consulta da agenda falhou");
        return "Não foi possível consultar a agenda. Não presuma que o contato está sem consulta; use list_appointments antes de marcar.";
      })
    : "";
  const variableDefinitions = parseVariableDefinitions(agent.variableDefinitions);
  const variableValues = await loadConversationVariables(tenantId, conversationId).catch(() => {
    console.error("[orchestrator] variáveis da conversa indisponíveis");
    return {};
  });
  const editedVariables = await loadEditedVariableKeys(tenantId, conversationId);

  const handoffEnabled = actions.some((a) => a.key === "handoff_human");
  const pendingAssets = leadCampaign && !viaInstagram
    ? leadCampaign.assets.filter((asset) => !leadCampaign.sentAssetIds.includes(asset.id))
    : [];
  // CRM-12: voltou para a IA porque a equipe não respondeu no prazo.
  const autoReturnContext = isTest ? "" : await autoReturnTurnInstruction(tenantId, conversationId);

  const recovery = isTest || input.dryRunScheduling || input.historyOverride ? null :
    await recoveryTurn(tenantId, leadId, conversationId, agent.noShowConfig).catch(() => null);

  return {
    now, timezone: calendar.timezone, companyFacts, recess, recovery, actions, history, retrieved, scheduleConfig, scheduleContext, timeContext, appointmentsContext,
    variableDefinitions, variableValues, editedVariables, handoffEnabled, pendingAssets, autoReturnContext,
  };
}

/** As ferramentas deste turno: as habilitadas no agente mais as da campanha do lead. */
export function turnToolSchemas(context: TurnContext, leadCampaign: LeadCampaign | null | undefined) {
  const { actions, scheduleConfig, variableDefinitions, pendingAssets, handoffEnabled, recess, recovery } = context;
  const handoff = actions.find((a) => a.key === "handoff_human");
  const toolSchemas = getToolSchemas(
    actions.map((a) => a.key),
    scheduleConfig,
    variableDefinitions,
    handoff ? parseHandoffConfig(handoff.config) : undefined,
  ).filter((tool) => !recess.paused || !isBookingTool(tool.name));
  if (leadCampaign && pendingAssets.length) toolSchemas.push(sendCampaignMediaSchema(pendingAssets.map((a) => a.id)));
  if (leadCampaign?.rules.outside === "handoff" && restrictsSchedule(leadCampaign.rules) && !handoffEnabled) {
    toolSchemas.push(campaignHandoffSchema);
  }
  if (recovery?.record) toolSchemas.push(reasonTool);
  return toolSchemas;
}
