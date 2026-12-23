// A ficha "Seu agente" em blocos, para a tela de criação. Função pura: sem banco, usada por componente "use client".
import type { AgentBrief, AgentFunction, BriefField, FieldState, PricePolicy, QuestionCode } from "@/modules/agent-brief/types";

/** Estado mostrado ao dono: cada item da ficha está feito, a confirmar, pulado ou ainda não respondido. */
export type ItemStatus = "feito" | "a_confirmar" | "pulado" | "pendente";

export type PanelItem = {
  code: QuestionCode;
  /** "Função", "Preço"... */
  title: string;
  status: ItemStatus;
  /** O que o agente guardou, em frase curta; vazio quando não há resposta. */
  summary: string;
  /** Mensagem que o clique no item manda ao chat. */
  changeRequest: string;
};

export const STATUS_LABEL: Record<ItemStatus, string> = {
  feito: "Feito",
  a_confirmar: "A confirmar",
  pulado: "Pulado",
  pendente: "Ainda não respondido",
};

const FUNCTION_LABEL: Record<AgentFunction, string> = {
  atender_agendar: "Atender e agendar",
  confirmar_horarios: "Confirmar horários",
  retomar: "Retomar quem sumiu",
  qualificar: "Qualificar e passar para a equipe",
  curriculos: "Receber currículos",
  campanha: "Uma campanha",
  outra: "Outra função",
};
const PRICE_LABEL: Record<PricePolicy, string> = {
  valor: "Passa o valor",
  a_partir_de: "Só diz “a partir de”",
  nao_fala: "Não fala de preço",
  depende: "Depende do serviço",
};
const HOURS_LABEL = { sempre: "Dia e noite", horario_da_empresa: "Só no horário da empresa", fora_do_horario: "Só fora do horário" } as const;
const SCHEDULING_LABEL = { direto: "Marca direto na agenda", anotar: "Anota e a equipe confirma" } as const;
const TONE_LABEL = { formal: "Formal", proximo: "Próximo", descontraido: "Descontraído" } as const;
const AUDIENCE_LABEL = { todos: "Todos que escreverem", publico: "Só um público", numero_existente: "Número que já uso", outro_numero: "Outro número" } as const;

const statusOf = (state: FieldState | undefined): ItemStatus =>
  state === "confirmado" ? "feito" : state === "a_confirmar" ? "a_confirmar" : state === "pulado" ? "pulado" : "pendente";

const list = (items: string[] | null | undefined) => (items?.length ? items.join(", ") : "");

type Def = { code: QuestionCode; title: string; ask: string; read: (brief: AgentBrief) => { field?: BriefField<unknown>; summary: string } };

const DEFS: readonly Def[] = [
  { code: "B1", title: "Função", ask: "a função do agente", read: (b) => ({ field: b.role, summary: b.role.value ? FUNCTION_LABEL[b.role.value] : "" }) },
  { code: "B2", title: "Público e número", ask: "quem ele atende e o número", read: (b) => ({
      field: b.audience,
      summary: b.audience.value ? [AUDIENCE_LABEL[b.audience.value.kind], b.audience.value.text].filter(Boolean).join(": ") : "" }) },
  { code: "B3", title: "Tarefas", ask: "as tarefas", read: (b) => ({ field: b.tasks, summary: list(b.tasks.value) }) },
  { code: "B4", title: "Agenda", ask: "como ele usa a agenda", read: (b) => ({ field: b.schedulingMode, summary: b.schedulingMode.value ? SCHEDULING_LABEL[b.schedulingMode.value] : "" }) },
  { code: "B5", title: "Preço", ask: "o que ele fala de preço", read: (b) => ({ field: b.pricePolicy, summary: b.pricePolicy.value ? PRICE_LABEL[b.pricePolicy.value] : "" }) },
  { code: "B6", title: "Perguntas que ele faz", ask: "as perguntas que ele faz", read: (b) => ({ field: b.ask, summary: list(b.ask.value) }) },
  { code: "B7", title: "Equipe", ask: "quando ele chama alguém da equipe", read: (b) => ({
      field: b.handoff,
      summary: b.handoff.value ? [list(b.handoff.value.triggers), b.handoff.value.who && `chama ${b.handoff.value.who}`].filter(Boolean).join(" · ") : "" }) },
  { code: "B8", title: "Horário", ask: "o horário em que ele responde", read: (b) => ({ field: b.agentHours, summary: b.agentHours.value ? HOURS_LABEL[b.agentHours.value] : "" }) },
  { code: "B9", title: "Conhecimento", ask: "o que só ele sabe ou nunca diz", read: (b) => ({
      field: b.knowledge,
      summary: b.knowledge.value ? [b.knowledge.value.know && "tem orientações próprias", b.knowledge.value.never && "tem o que nunca dizer"].filter(Boolean).join(" · ") : "" }) },
  { code: "B10", title: "Nome e tom", ask: "o nome e o tom", read: (b) => ({
      field: b.agentName ?? b.tone,
      summary: [b.agentName?.value, b.tone?.value && TONE_LABEL[b.tone.value]].filter(Boolean).join(" · ") }) },
];

/** Blocos que se aplicam à função e ao nicho (a lista vem de `applicableQuestions`), na ordem B1..B10. */
export function panelItems(brief: AgentBrief, applicable: readonly QuestionCode[]): PanelItem[] {
  return DEFS.filter((def) => def.code === "B1" || applicable.includes(def.code)).map((def) => {
    const { field, summary } = def.read(brief);
    const status = summary || field?.state === "pulado" ? statusOf(field?.state) : "pendente";
    return { code: def.code, title: def.title, status, summary, changeRequest: `Quero mudar ${def.ask}` };
  });
}

/** Andamento por blocos: respondido ou pulado conta como tratado; "a confirmar" ainda não. */
export function progressOf(items: readonly PanelItem[]): { done: number; total: number; percent: number } {
  const done = items.filter((item) => item.status === "feito" || item.status === "pulado").length;
  const total = items.length;
  return { done, total, percent: total ? Math.round((done / total) * 100) : 0 };
}

/** Texto que o clique em "responder" de um item pulado manda ao chat. */
export function answerRequest(code: QuestionCode): string {
  const def = DEFS.find((item) => item.code === code);
  return def ? `Quero responder agora: ${def.ask}` : "Quero continuar de onde parei";
}

/** Onde o rascunho parou, em frase simples, para a lista "Rascunhos". */
export function draftProgress(lastCode: QuestionCode | null): string {
  const title = DEFS.find((def) => def.code === lastCode)?.title;
  return title ? `Parou em: ${title.toLocaleLowerCase("pt-BR")}` : "Ainda não começou a responder";
}
