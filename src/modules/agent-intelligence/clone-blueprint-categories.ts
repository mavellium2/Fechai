import { parseScheduleConfig, describeSchedule } from "@/modules/scheduling/config";
import { parseFollowUpConfig, describeFollowUp, describeWindow } from "@/modules/follow-up/config";
import { parseHandoffConfig } from "@/modules/crm/handoff-config";
import { parseBirthdayReminderConfig } from "@/modules/crm/birthday-config";
import { recoveryConfig } from "@/modules/crm/no-show-config";
import type { catalogVoiceByReferenceId } from "@/modules/voice/catalog";
import { parseVoiceStyle } from "@/modules/voice/style";
import type { VariableDefinition } from "@/modules/crm/variable-definitions";
import type { PersonaAnswers } from "@/modules/agent-engine/persona";
import type { CloneBlueprintCategory } from "./clone-policy";

export type BlueprintAgentSummary = {
  name: string;
  systemPrompt: string;
  objective: string;
  listenAudio: boolean;
  stopOnEmoji: boolean;
  speakReplies: boolean;
  voiceStyle: string;
  voicePrompt: string;
  speechBlocklist: string;
  birthdayReminderConfig: unknown;
  noShowConfig: unknown;
};

export function excerptText(text: string, max = 260): string {
  const clean = text.trim();
  if (!clean) return "Não configurado";
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

export function buildIdentityAndPersonalityCategories(
  agent: BlueprintAgentSummary,
  persona: PersonaAnswers,
): CloneBlueprintCategory[] {
  return [
    {
      id: "identity",
      label: "Identidade",
      description: "Como ele se apresenta e o ramo. O nome da empresa de origem nunca vai.",
      items: [
        { id: "identity.name", categoryId: "identity", label: "Nome do agente", description: "Como o agente se apresenta no atendimento.", available: Boolean(persona.agentName || agent.name), preview: persona.agentName || agent.name },
        { id: "identity.sector", categoryId: "identity", label: "Segmento", description: "O ramo em que ele atende.", available: Boolean(persona.sector), unavailableReason: "Segmento ainda não preenchido.", preview: persona.sector || "Não definido" },
      ],
    },
    {
      id: "personality",
      label: "Personalidade e comportamento",
      description: "Como ele fala, escreve e reage.",
      items: [
        { id: "personality.tone", categoryId: "personality", label: "Tom de voz", description: "O jeito de falar em cada resposta.", available: Boolean(persona.tone), unavailableReason: "Tom de voz não definido.", preview: persona.tone || "Não definido" },
        { id: "personality.writingStyle", categoryId: "personality", label: "Estilo de escrita", description: "Tamanho das frases, emojis e formato das mensagens.", available: Boolean(persona.writingStyle), unavailableReason: "Estilo de escrita não definido.", preview: persona.writingStyle || "Padrão" },
        { id: "personality.listenAudio", categoryId: "personality", label: "Ouvir áudios", description: "O que ele faz quando recebe um áudio.", available: true, preview: agent.listenAudio ? "Ligado" : "Desligado: ele não ouve os áudios" },
        { id: "personality.stopOnEmoji", categoryId: "personality", label: "Pausar com emoji", description: "Ele para quando alguém da equipe reage com emoji.", available: true, preview: agent.stopOnEmoji ? "Ligado" : "Desligado" },
      ],
    },
  ];
}

const messagesLabel = (count: number) => (count === 1 ? "1 mensagem" : `${count} mensagens`);

export function buildPromptsAndRulesCategories(
  agent: BlueprintAgentSummary,
  persona: PersonaAnswers,
  rules: string[],
  variables: VariableDefinition[],
): CloneBlueprintCategory[] {
  return [
    {
      id: "prompts",
      label: "Objetivo e instruções",
      description: "O que ele busca em cada conversa e como deve agir.",
      items: [
        { id: "prompts.objective", categoryId: "prompts", label: "Objetivo principal", description: "Aonde ele tenta levar a conversa.", available: Boolean(agent.objective || persona.objective), unavailableReason: "Objetivo ainda não preenchido.", preview: excerptText(agent.objective || persona.objective, 220) },
        { id: "prompts.offer", categoryId: "prompts", label: "Oferta e pontos de destaque", description: "O que ele apresenta sem que perguntem.", available: Boolean(persona.offer), unavailableReason: "Oferta ainda não preenchida.", preview: excerptText(persona.offer, 220) },
        { id: "prompts.systemPrompt", categoryId: "prompts", label: "Instruções completas", description: "O texto que orienta todo o comportamento do agente.", available: Boolean(agent.systemPrompt.trim()), unavailableReason: "Sem instruções.", sanitizedNote: "O nome da empresa de origem é trocado pelo da empresa de destino.", preview: excerptText(agent.systemPrompt, 420) },
      ],
    },
    {
      id: "rules",
      label: "Regras de negócio",
      description: "O que ele evita e quais dados pergunta. As respostas dos contatos não vão.",
      items: [
        { id: "rules.avoid", categoryId: "rules", label: "O que evitar", description: "Regras que ele sempre segue.", available: rules.length > 0, unavailableReason: "Nenhuma regra cadastrada.", preview: rules.length > 0 ? rules.slice(0, 4).map((r) => `• ${r}`).join("\n") : "Sem regras cadastradas" },
        { id: "rules.variables", categoryId: "rules", label: "Dados que ele pergunta", description: "Só os nomes e as descrições. As respostas dos contatos não vão.", available: variables.length > 0, unavailableReason: "Nenhum dado personalizado.", preview: variables.length > 0 ? variables.map((v) => `${v.key}: ${v.description}`).join("\n") : "Só os dados padrão" },
      ],
    },
  ];
}

export function buildVoiceCategory(
  agent: BlueprintAgentSummary,
  catalogVoice: ReturnType<typeof catalogVoiceByReferenceId>,
  hasRecordedVoice: boolean,
): CloneBlueprintCategory {
  const voiceStyle = parseVoiceStyle(agent.voiceStyle);
  return {
    id: "voice",
    label: "Voz",
    description: "Como ele fala em áudio. Voz gravada de uma pessoa nunca é copiada.",
    items: [
      { id: "voice.catalogVoice", categoryId: "voice", label: "Voz pronta do catálogo", description: "Voz pronta, disponível para todas as empresas.", available: Boolean(catalogVoice), unavailableReason: hasRecordedVoice ? "A voz foi gravada por uma pessoa e não pode ser copiada." : "Nenhuma voz pronta selecionada.", preview: catalogVoice ? `${catalogVoice.name}: ${catalogVoice.description}` : "Sem voz do catálogo" },
      { id: "voice.style", categoryId: "voice", label: "Jeito de falar", description: "Se a fala é mais calma ou mais animada.", available: true, preview: `${voiceStyle.label}: ${voiceStyle.description}` },
      { id: "voice.prompt", categoryId: "voice", label: "Orientações para áudio", description: "Como escrever o que vai ser falado.", available: Boolean(agent.voicePrompt.trim()), unavailableReason: "Sem orientações.", preview: excerptText(agent.voicePrompt, 240) },
      { id: "voice.blocklist", categoryId: "voice", label: "Palavras que ele não fala", description: "Retiradas antes de gerar o áudio.", available: Boolean(agent.speechBlocklist.trim()), unavailableReason: "Lista vazia.", preview: excerptText(agent.speechBlocklist, 200) },
      { id: "voice.speakReplies", categoryId: "voice", label: "Responder em áudio", description: "Responde com áudio quando o contato manda áudio.", available: Boolean(agent.speakReplies && catalogVoice), unavailableReason: !agent.speakReplies ? "Desligado na origem." : "Precisa de uma voz pronta do catálogo.", dependsOn: ["voice.catalogVoice"], preview: agent.speakReplies ? "Ligado na origem" : "Desligado" },
    ],
  };
}

export function buildFlowsAndToolsCategories(
  actionsByKey: Map<string, { enabled: boolean; config: unknown }>,
): CloneBlueprintCategory[] {
  const scheduleAction = actionsByKey.get("schedule_meeting");
  const followUpAction = actionsByKey.get("follow_up");
  const handoffAction = actionsByKey.get("handoff_human");
  const disqualifyAction = actionsByKey.get("disqualify_lead");
  const scheduleCfg = parseScheduleConfig(scheduleAction?.config);
  const followUpCfg = parseFollowUpConfig(followUpAction?.config);
  const handoffCfg = parseHandoffConfig(handoffAction?.config);

  return [
    {
      id: "flows",
      label: "Mensagens de retorno",
      description: "O que ele manda quando o contato some ou não decide.",
      items: [
        { id: "flows.followUpNoReply", categoryId: "flows", label: "Para quem parou de responder", description: messagesLabel(followUpCfg.noReply.steps.length), available: followUpCfg.noReply.steps.length > 0, dependsOn: ["tools.follow_up"], preview: followUpCfg.noReply.enabled ? followUpCfg.noReply.steps.slice(0, 3).map((s, i) => `${i + 1}. ${excerptText(s.message, 90)}`).join("\n") : "Desligadas na origem" },
        { id: "flows.followUpDeclined", categoryId: "flows", label: "Para quem não quis agendar agora", description: messagesLabel(followUpCfg.declined.steps.length), available: followUpCfg.declined.steps.length > 0, dependsOn: ["tools.follow_up"], preview: followUpCfg.declined.enabled ? followUpCfg.declined.steps.slice(0, 3).map((s, i) => `${i + 1}. ${excerptText(s.message, 90)}`).join("\n") : "Desligadas na origem" },
        { id: "flows.followUpWindow", categoryId: "flows", label: "Horário de envio", description: "Quando essas mensagens podem sair.", available: true, dependsOn: ["tools.follow_up"], preview: describeWindow(followUpCfg.window) },
      ],
    },
    {
      id: "tools",
      label: "Habilidades",
      description: "O que ele sabe fazer. Grupos, endereços e senhas são sempre retirados.",
      items: [
        { id: "tools.schedule_meeting", categoryId: "tools", label: "Agendar horário", description: "Dias, horários, duração e antecedência.", available: Boolean(scheduleAction), consumesActionSlot: Boolean(scheduleAction?.enabled), sanitizedNote: "Vai sem endereço, datas bloqueadas, Clinicorp e modelos da Meta.", preview: `${scheduleAction?.enabled ? "Ligada" : "Desligada"} · ${describeSchedule(scheduleCfg)}` },
        { id: "tools.follow_up", categoryId: "tools", label: "Mandar mensagens de retorno", description: "Liga o envio das mensagens de retorno escolhidas.", available: Boolean(followUpAction), consumesActionSlot: Boolean(followUpAction?.enabled), preview: `${followUpAction?.enabled ? "Ligada" : "Desligada"} · ${describeFollowUp(followUpCfg)}` },
        { id: "tools.handoff_human", categoryId: "tools", label: "Passar para uma pessoa", description: "Quando chamar a equipe e se ele para de responder.", available: Boolean(handoffAction), consumesActionSlot: Boolean(handoffAction?.enabled), sanitizedNote: handoffCfg.groupId ? "Vai sem o grupo de WhatsApp da origem." : undefined, preview: `${handoffAction?.enabled ? "Ligada" : "Desligada"} · ${handoffCfg.whileWaiting === "pause" ? "para de responder" : "continua respondendo"}` },
        { id: "tools.disqualify_lead", categoryId: "tools", label: "Triagem de contatos", description: "Encerra com educação quando o contato está fora do perfil.", available: Boolean(disqualifyAction), consumesActionSlot: Boolean(disqualifyAction?.enabled), preview: disqualifyAction?.enabled ? "Ligada na origem" : "Desligada na origem" },
      ],
    },
  ];
}

export function buildIntegrationsKnowledgeAutomationsCategories(
  agent: BlueprintAgentSummary,
  actionsByKey: Map<string, { enabled: boolean; config: unknown }>,
  eligibleDocsCount: number,
  totalDocsCount: number,
): CloneBlueprintCategory[] {
  const scheduleAction = actionsByKey.get("schedule_meeting");
  const scheduleCfg = parseScheduleConfig(scheduleAction?.config);
  const birthdayCfg = parseBirthdayReminderConfig(agent.birthdayReminderConfig);
  const noShowCfg = recoveryConfig(agent.noShowConfig);

  return [
    {
      id: "integrations",
      label: "Lembretes de consulta",
      description: "Só os textos e horários. Conexões e senhas não vão.",
      items: [
        { id: "integrations.schedulingPreferences", categoryId: "integrations", label: "Textos dos lembretes", description: "O que ele manda antes da consulta.", available: Boolean(scheduleAction), dependsOn: ["tools.schedule_meeting"], sanitizedNote: "As conexões com Google, Clinicorp e iCloud não são copiadas.", preview: scheduleCfg.reminderEnabled ? (scheduleCfg.reminders.length === 1 ? "1 lembrete" : `${scheduleCfg.reminders.length} lembretes`) : "Lembretes desligados" },
      ],
    },
    {
      id: "knowledge",
      label: "Documentos",
      description: "Só os liberados para cópias. Arquivos enviados e respostas a contatos não vão.",
      items: [
        { id: "knowledge.reusableDocs", categoryId: "knowledge", label: "Documentos liberados", description: "Escolha um a um.", available: eligibleDocsCount > 0, unavailableReason: totalDocsCount === 0 ? "Sem documentos." : "Nenhum documento foi liberado para cópias.", preview: eligibleDocsCount > 0 ? `${eligibleDocsCount} de ${totalDocsCount} liberados` : "Nenhum documento liberado" },
      ],
    },
    {
      id: "automations",
      label: "Automações",
      description: "Sempre chegam desligadas no destino.",
      items: [
        { id: "automations.birthday", categoryId: "automations", label: "Mensagem de aniversário", description: "Texto e horário de envio.", available: Boolean(agent.birthdayReminderConfig), unavailableReason: "Não configurada na origem.", sanitizedNote: "Chega desligada, sem desconto e sem modelo da Meta.", preview: excerptText(birthdayCfg.text, 160) },
        { id: "automations.noShow", categoryId: "automations", label: "Mensagem para quem faltou", description: "Pergunta o motivo e oferece outro horário.", available: Boolean(agent.noShowConfig), unavailableReason: "Não configurada na origem.", sanitizedNote: "Chega desligada e sem modelo da Meta.", preview: `${noShowCfg.hours}h depois da falta: ${excerptText(noShowCfg.text, 140)}` },
      ],
    },
  ];
}
