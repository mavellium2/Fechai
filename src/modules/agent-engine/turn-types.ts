import type { WhatsappContactInbound } from "@/modules/whatsapp/inbound-proof";
import type { RecessTemplate } from "./recesses";
import type { SandboxDraft, SandboxInspection } from "./sandbox-draft";
import type { ToolContext } from "./tools";

/**
 * `ok` — o agente respondeu.
 * `agent_off` — existe agente, mas ele está desligado: a mensagem do contato
 *   fica registrada e NINGUÉM responde (é o ponto do botão de desligar). O
 *   sandbox pula essa checagem (`skipEnabledCheck`) — desligar cala o agente
 *   para o cliente, não para quem está ajustando a persona.
 * `human_handling` — um humano respondeu manualmente pelo painel nesta
 *   conversa (`sendManualMessage`); a IA fica em silêncio só aqui até a
 *   conversa ser devolvida a ela. Diferente de `agent_off`: as outras
 *   conversas do mesmo agente continuam respondidas normalmente.
 * `no_agent` — a conta não tem agente ativo.
 * `limit_reached` — a conta esgotou a cota de mensagens do mês, ou o teste
 *   grátis expirou (ver `modules/billing/usage.ts`): a mensagem fica
 *   registrada e a conversa sobe para "precisa de você", mas a IA fica em
 *   silêncio. O sandbox pula essa checagem (`skipUsageCheck`): testar não é
 *   atendimento.
 *
 * `patient` — paciente da casa (`Lead.patientSince`): a resposta fica com a equipe.
 *
 * `superseded` — o contato escreveu de novo enquanto o agente preparava a
 *   resposta; quem responde é o turno da mensagem mais nova, que lê todas.
 *
 * Quem chama decide o que fazer com o silêncio: o webhook do WhatsApp não
 * manda nada, o widget não mostra bolha, o sandbox explica o motivo na tela.
 */
export type TurnStatus = "ok" | "agent_off" | "human_handling" | "patient" | "no_agent" | "limit_reached" | "superseded";

export type AgentTurn = {
  reply: string;
  toolsUsed: string[];
  status: TurnStatus;
  /** id da mensagem da resposta gravada no histórico — o webhook usa para anexar o key.id do WhatsApp e não duplicar o eco fromMe. */
  replyMessageId?: string;
  recessTemplate?: RecessTemplate;
  inspection?: SandboxInspection;
  /** Arquivos da campanha que o agente pediu para enviar depois do texto. */
  media?: NonNullable<ToolContext["outgoingMedia"]>;
};

export type AgentTurnInput = {
  tenantId: string;
  conversationId: string;
  leadId: string;
  userMessage: string;
  /** Mídia da mensagem recebida, quando o contato falou por áudio. */
  incomingAudioUrl?: string | null;
  /** Duração do áudio recebido, em segundos — base do tempo de áudio no ROI mensal. */
  incomingAudioSeconds?: number | null;
  /** O contato falou por áudio; permite aplicar as instruções de fala se houver voz ativa. */
  incomingWasAudio?: boolean;
  /** Id do áudio no WhatsApp para ignorar reentregas do webhook. */
  incomingMessageKeyId?: string;
  /** Evidência do número que recebeu a mensagem autenticada no webhook. */
  whatsappInbound?: WhatsappContactInbound;
  /**
   * Só a entrada de contato real passa isto: espera esse tempo e, se o contato
   * escreveu de novo, deixa a resposta para o turno da mensagem mais nova.
   */
  settleMs?: number;
  /** Retomada explícita: usa a mensagem já registrada, sem duplicá-la no histórico. */
  existingUserMessageId?: string;
  /** Agente que deve atender. Omitido, usa o principal. */
  agentId?: string;
  /** Sandbox: pula a checagem de cota — testar não conta como atendimento. */
  skipUsageCheck?: boolean;
  /**
   * Sandbox: responde mesmo com o agente desligado. A chave geral existe para
   * calar o agente PARA O CLIENTE (WhatsApp, widget); o chat de teste é o
   * dono falando com o próprio agente, e é justamente com ele desligado que se
   * ajusta persona e base antes de religar. Só o sandbox passa isso — nenhum
   * canal com contato real.
   */
  skipEnabledCheck?: boolean;
  /**
   * Simulação da agenda: marcar, remarcar e cancelar só validam e descrevem o
   * que aconteceria, sem gravar nem espelhar (Clinicorp, Google, iCloud). Ligado
   * pelo chat de teste; ver `ToolContext.dryRun`.
   */
  dryRunScheduling?: boolean;
  /** Dia local do sandbox datado. Não muda os horários gravados nas mensagens. */
  simulationDate?: string;
  simulationTime?: string;
  /**
   * SÓ DE TESTE (simulação). Troca o prompt do agente por este texto neste turno,
   * sem gravar nada no agente. Usado quando vier preenchido; vazio ou só espaços é
   * ignorado e vale o prompt salvo. Vale só para a parte da persona: horário de
   * hoje, agenda, variáveis, base de conhecimento e a proteção contra injeção
   * continuam sendo montados pelo orquestrador. Nenhum canal com contato real
   * (WhatsApp, widget) passa isto: o único chamador é a variante "proposta" da
   * simulação pelo MCP (`agent-mcp/simulate.ts`).
   */
  systemPromptOverride?: string;
  sandboxDraft?: SandboxDraft;
  inspect?: boolean;
  historyOverride?: { role: "user" | "assistant"; content: string }[];
};
