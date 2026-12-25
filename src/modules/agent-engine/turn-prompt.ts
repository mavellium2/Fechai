import { campaignRulesPrompt } from "@/modules/campaigns/rules";
import { leadInsightRule } from "@/modules/lead-insights/tool";
import { stripBusinessInfoBlock } from "./company-facts";
import { INJECTION_GUARD } from "./injection-guard";
import { NATURAL_CONVERSATION_RULE } from "./natural-conversation";
import { INSTAGRAM_CHANNEL_RULE } from "@/modules/instagram/channel-rule";
import type { TurnContext, TurnScope } from "./turn-context";
import { unansweredRule } from "./unanswered-rule";
import { variablesSystemContext } from "@/modules/crm/variables";

const DEFAULT_SYSTEM =
  "Você é um atendente virtual comercial. Seja cordial e objetivo. Configure a persona em Configuração.";

export function personaPromptOf({ input, agent }: TurnScope): string {
  return input.systemPromptOverride?.trim() || agent.systemPrompt || DEFAULT_SYSTEM;
}

/** Monta o prompt do sistema. Função pura; a ordem dos blocos decide qual regra vence. */
export function buildSystemPrompt(scope: TurnScope, turn: TurnContext): string {
  const { input, agent, leadCampaign } = scope;
  const campaignContext = leadCampaign
    ? campaignRulesPrompt(leadCampaign.campaign, leadCampaign.rules, { handoffAvailable: turn.handoffEnabled, assets: turn.pendingAssets })
    : "";
  // Com fatos no Perfil, o bloco antigo do assistente (dentro da persona) sai:
  // não duplica nem diverge. Perfil vazio: o bloco antigo continua valendo.
  const persona = personaPromptOf(scope);
  return [
    turn.companyFacts ? stripBusinessInfoBlock(persona) : persona,
    // Camada 4: fatos da empresa, inseridos pelo sistema logo depois da persona e
    // antes de agenda, campanha e regras fixas (a ordem decide qual regra vence).
    turn.companyFacts,
    input.incomingWasAudio && agent.speakReplies && agent.voiceId && agent.voicePrompt.trim()
      ? `Ao formular a resposta que será falada, siga estas instruções de estilo de fala do dono da conta. Preserve fatos, horários, valores e o resultado das ferramentas:\n${agent.voicePrompt.trim()}`
      : "",
    // Depois da persona: a regra de datas precisa valer sobre os exemplos dela
    // ("Te esperamos amanhã às 10h" como modelo a repetir).
    turn.timeContext,
    // Depois da persona, para vencer exemplo de menu; antes de agenda e campanha, que decidem o conteúdo.
    NATURAL_CONVERSATION_RULE,
    turn.scheduleContext,
    // Depois da agenda geral: a regra da campanha vence o expediente normal.
    campaignContext,
    scope.viaInstagram && INSTAGRAM_CHANNEL_RULE,
    input.simulationDate && "Simulação de atendimento. Considere a data e a hora simuladas como o momento atual e responda como responderia ao contato, sem mencionar o teste.",
    turn.recess.prompt,
    turn.appointmentsContext,
    turn.autoReturnContext,
    turn.recovery?.prompt,
    variablesSystemContext(turn.variableDefinitions, turn.variableValues, turn.editedVariables),
    turn.retrieved?.text ?? "",
    unansweredRule(turn.retrieved),
    leadInsightRule(),
    INJECTION_GUARD,
  ]
    .filter(Boolean)
    .join("\n\n");
}
