/**
 * Dependências do modo `agent_flow`. Tudo que vem de outras peças (ficha do
 * agente, construtora do prompt, Perfil, sandbox) entra por aqui, para o turno
 * e os testes não dependerem delas diretamente. A ligação real fica em `deps.ts`.
 */
import type { AgentBrief, AgentBriefService, AgentFunction, FlowEntry, Question } from "@/modules/agent-brief/types";
import type { Niche } from "@/modules/agent-profile/fields";

export type { AgentBrief, AgentFunction, FlowEntry, Question };

export type FlowProfile = {
  niche: Niche;
  /** Valores do Perfil da conta, como DADO. */
  values: Record<string, unknown>;
  /** Serviços com valor cadastrado (B5 só pede preço se faltar). */
  pricedServices: number;
  /** Nomes dos serviços do Perfil, para citar na conversa. */
  serviceNames: string[];
  /** A conta já tem horário de atendimento cadastrado. */
  hasBusinessHours: boolean;
};

export type QuickRun = { ok: true; reply: string } | { ok: false };

export type FlowDeps = {
  brief: Pick<AgentBriefService, "getBrief" | "saveAnswer" | "applicableQuestions" | "nextQuestion" | "closing" | "activationBlockers">;
  copyBriefFrom: (tenantId: string, fromAgentId: string, toAgentId: string) => Promise<unknown>;
  suggestFunctionByPain: (pain: string, niche: Niche) => AgentFunction | null;
  /** `buildAgentPrompt`: falha nunca derruba o turno (quem chama captura). */
  rebuildPrompt: (tenantId: string, agentId: string) => Promise<unknown>;
  profile: (tenantId: string) => Promise<FlowProfile>;
  /** Outros agentes da conta, com a função deles. */
  otherAgents: (tenantId: string, exceptAgentId: string) => Promise<{ id: string; name: string; role: AgentFunction | null }[]>;
  agentName: (tenantId: string, agentId: string) => Promise<string | null>;
  /** Roda uma fala simulada no motor, em conversa de teste. Nunca envia ao contato. */
  runSandbox: (tenantId: string, agentId: string, userMessage: string) => Promise<QuickRun>;
  /** Frase de cliente criada pela IA (função "outra" e campanha). */
  generateSituation: (tenantId: string, description: string) => Promise<string | null>;
};

/** Frases curtas de "o que a função faz", no jeito de falar do cliente. */
export const FUNCTION_VERB: Record<AgentFunction, string> = {
  atender_agendar: "atende e agenda",
  confirmar_horarios: "confirma os horários",
  retomar: "retoma quem sumiu",
  qualificar: "entende o que a pessoa procura e passa para a equipe",
  curriculos: "recebe currículos",
  campanha: "cuida de uma campanha",
  outra: "faz o que você descrever",
};

/** A função como nome, para listas ("Você já tem a Bia, que confirma os horários"). */
export const FUNCTION_NAME: Record<AgentFunction, string> = {
  atender_agendar: "atender e agendar",
  confirmar_horarios: "confirmar horários",
  retomar: "retomar quem sumiu",
  qualificar: "qualificar e passar para a equipe",
  curriculos: "receber currículos",
  campanha: "uma campanha",
  outra: "outra função",
};
