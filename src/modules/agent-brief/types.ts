import type { Niche } from "@/modules/agent-profile/fields";

/**
 * Contrato do Fluxo B, criar agente (docs/SDD/roteiro-de-entrada.md, fase 3).
 * Quatro peças trabalham contra este arquivo:
 * - `agent-brief/` (dados e roteiro): a ficha do agente, as perguntas B1 a B10, bloqueios de ativação, fechamento;
 * - `agent-builder/`: monta o prompt em nove camadas (construtora, revisora, versões);
 * - `agent-assistant/` (modo `agent_flow`): a entrevistadora, que conversa com o dono;
 * - telas: entradas (primeiro, novo, copiar), "Como este agente pensa", fechamento e ativação.
 *
 * A ficha do agente guarda só o que é DO AGENTE. O que vale para o negócio
 * inteiro mora no Perfil (`business-profile`). O Fluxo B nunca pergunta o que
 * já está confirmado no Perfil.
 */

export type AgentFunction =
  | "atender_agendar"
  | "confirmar_horarios"
  | "retomar"
  | "qualificar"
  | "curriculos"
  | "campanha"
  | "outra";

export const AGENT_FUNCTIONS: readonly AgentFunction[] = [
  "atender_agendar", "confirmar_horarios", "retomar", "qualificar", "curriculos", "campanha", "outra",
];

export type QuestionCode = "B1" | "B2" | "B3" | "B4" | "B5" | "B6" | "B7" | "B8" | "B9" | "B10";

export type FieldState = "vazio" | "a_confirmar" | "confirmado" | "pulado";
export type FieldOrigin = "dono" | "material" | "ia";

/** Cada campo da ficha guarda valor, estado, origem e data. */
export type BriefField<T> = { value: T | null; state: FieldState; origin: FieldOrigin; updatedAt: string };

export type PricePolicy = "valor" | "a_partir_de" | "nao_fala" | "depende";
export type SchedulingMode = "direto" | "anotar";
export type AgentHours = "sempre" | "horario_da_empresa" | "fora_do_horario";
export type EntryRule = "todos" | "publico" | "numero_existente" | "outro_numero";

/** A ficha do agente (`Agent.brief`, Json). Nome e tom ficam na persona (B10); preço do Perfil. */
export type AgentBrief = {
  version: 1;
  /** B1 */
  role: BriefField<AgentFunction>;
  /** B1, texto livre que o dono escreveu antes de a IA escolher a função. */
  roleText?: BriefField<string>;
  /** B2: quem ele atende. */
  audience: BriefField<{ kind: EntryRule; text?: string }>;
  /** B2: regra de entrada quando o número é compartilhado (fase 5; aqui só guarda o texto). */
  routingRule?: BriefField<string>;
  /** B3 */
  tasks: BriefField<string[]>;
  /** B4 */
  schedulingMode: BriefField<SchedulingMode>;
  /** B5: regra geral do agente. */
  pricePolicy: BriefField<PricePolicy>;
  /** B6: até 5 itens, um por vez na conversa. */
  ask: BriefField<string[]>;
  /** B7 */
  handoff: BriefField<{ triggers: string[]; who?: string }>;
  /** B8 */
  agentHours: BriefField<AgentHours>;
  /** B9: fica no agente, não no Perfil. */
  knowledge: BriefField<{ know?: string; never?: string }>;
  /** B10 (cópia de leitura; a fonte é a persona). */
  agentName?: BriefField<string>;
  tone?: BriefField<"formal" | "proximo" | "descontraido">;
  /** Última pergunta respondida, para retomar de onde parou. */
  lastCode?: QuestionCode;
  startedAt: string;
  completedAt?: string;
};

export type Question = {
  code: QuestionCode;
  text: string;
  /** Atalhos: botões são atalho, nunca a única saída (texto livre sempre aceito). */
  shortcuts: string[];
  /** Pular aparece em toda pergunta. */
  skippable: true;
};

export type Closing = { does: string[]; doesNot: string[]; missing: { code: QuestionCode | "ativacao"; label: string }[] };

/** O que o roteiro (`agent-brief/service.ts`) oferece às outras peças. */
export type AgentBriefService = {
  /** Ficha do agente (cria vazia, com `startedAt`, se não existir). Sempre filtra por tenantId e agentId da conta. */
  getBrief(tenantId: string, agentId: string): Promise<AgentBrief>;
  /** Grava a resposta de uma pergunta (ou `pulado`). Devolve a ficha. Evento de medição: só código e horário. */
  saveAnswer(tenantId: string, agentId: string, code: QuestionCode, answer: unknown, opts: { origin: FieldOrigin; state?: FieldState }): Promise<{ ok: true; brief: AgentBrief } | { ok: false; error: string }>;
  /** Perguntas que se aplicam à função e ao nicho (tabela "Quais perguntas cada função usa"), na ordem B1..B10. */
  applicableQuestions(role: AgentFunction | null, niche: Niche): QuestionCode[];
  /** Próxima pergunta sem resposta (nem pulada), pulando o que o Perfil já confirmou; `null` ao acabar. */
  nextQuestion(tenantId: string, agentId: string): Promise<Question | null>;
  /** Itens que impedem Ativar, cada um com o motivo escrito. Vazio = pode ativar. WhatsApp conectado é conferido por quem ativa. */
  activationBlockers(tenantId: string, agentId: string): Promise<string[]>;
  /** Listas do fechamento, montadas pela configuração real. */
  closing(tenantId: string, agentId: string): Promise<Closing>;
};

/** Como a tela abre o fluxo no chat do assistente (Server Actions de `assistant-actions.ts`). */
export type FlowEntry = "primeiro" | "novo" | "copia";
export type FlowInput = { mode: "agent_flow"; entry: FlowEntry; copyFromAgentId?: string };
