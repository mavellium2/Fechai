import type { Niche } from "@/modules/agent-profile/fields";
import type { AgentFunction, QuestionCode } from "./types";

/**
 * Dados do roteiro do Fluxo B (docs/SDD/roteiro-de-entrada.md): atalhos, tarefas
 * padrão, itens da B6 e gatilhos da B7 por nicho, e a função sugerida por dor.
 * Sem banco: importável de qualquer lugar.
 */

export const FUNCTION_LABELS: Record<AgentFunction, string> = {
  atender_agendar: "Atender e agendar",
  confirmar_horarios: "Confirmar horários",
  retomar: "Retomar quem sumiu",
  qualificar: "Qualificar e passar para a equipe",
  curriculos: "Receber currículos",
  campanha: "Uma campanha",
  outra: "Outra coisa",
};

/** Ações do agente (`TenantAction.key`) que uma tarefa precisa para valer de verdade. */
export type TaskNeed =
  | { kind: "none" }
  | { kind: "action"; key: "schedule_meeting" | "register_lead" | "mark_hot_lead" | "follow_up" | "handoff_human" }
  /** Marcar horário: direto (ação de agenda + agenda conectada) ou anotando para a equipe confirmar. */
  | { kind: "schedule" }
  /** Lembrete de horário (`Agent.noShowConfig`). */
  | { kind: "reminder" };

export type TaskDef = { label: string; need: TaskNeed };

const none: TaskNeed = { kind: "none" };
const act = (key: Extract<TaskNeed, { kind: "action" }>["key"]): TaskNeed => ({ kind: "action", key });

const slot = (niche: Niche) => (niche === "odontologia" ? "consultas" : niche === "imobiliaria" ? "visitas" : "horários");

/** Todas as tarefas que o roteiro conhece, por função (B3). Tarefa fora desta lista é texto livre do dono. */
export function taskCatalog(role: AgentFunction, niche: Niche): TaskDef[] {
  switch (role) {
    case "atender_agendar":
      return [
        { label: "Tirar dúvidas", need: none },
        { label: `Marcar ${slot(niche)}`, need: { kind: "schedule" } },
        { label: "Registrar o contato", need: act("register_lead") },
      ];
    case "confirmar_horarios":
      return [
        { label: `Lembrar dos ${slot(niche)} marcados`, need: { kind: "reminder" } },
        { label: "Pedir a confirmação de presença", need: { kind: "reminder" } },
        { label: `Remarcar ${slot(niche)}`, need: { kind: "schedule" } },
      ];
    case "retomar":
      return [{ label: "Retomar quem parou de responder", need: act("follow_up") }, { label: "Tirar dúvidas", need: none }];
    case "qualificar":
      return [
        { label: "Tirar dúvidas", need: none },
        { label: "Fazer as perguntas para conhecer o contato", need: none },
        { label: "Marcar contato com interesse alto", need: act("mark_hot_lead") },
        { label: "Passar para a equipe", need: act("handoff_human") },
      ];
    case "curriculos":
      return [{ label: "Receber currículos", need: act("register_lead") }, { label: "Tirar dúvidas sobre as vagas", need: none }];
    case "campanha":
      return [
        { label: "Atender quem veio da campanha", need: none },
        { label: `Marcar ${slot(niche)}`, need: { kind: "schedule" } },
        { label: "Registrar o contato", need: act("register_lead") },
      ];
    case "outra":
      return [
        { label: "Tirar dúvidas", need: none },
        { label: `Marcar ${slot(niche)}`, need: { kind: "schedule" } },
        { label: "Passar valores", need: none },
        { label: "Retomar quem parou de responder", need: act("follow_up") },
      ];
  }
}

/** B3: as tarefas da função, já marcadas. Só a primeira de "Confirmar horários" e "Retomar" é o núcleo; as demais são sugestão. */
export function defaultTasks(role: AgentFunction, niche: Niche): string[] {
  const catalog = taskCatalog(role, niche).map((task) => task.label);
  if (role === "confirmar_horarios") return catalog.slice(0, 2);
  if (role === "outra") return catalog.slice(0, 1);
  if (role === "campanha" || role === "qualificar") return catalog.slice(0, 2);
  return catalog;
}

export const normalize = (text: string): string =>
  text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** O que a tarefa exige para valer. Procura em todas as funções; texto livre do dono não exige nada configurável. */
export function taskNeed(label: string, niche: Niche): TaskNeed | null {
  const wanted = normalize(label);
  const roles = Object.keys(FUNCTION_LABELS) as AgentFunction[];
  for (const role of roles) {
    const hit = taskCatalog(role, niche).find((task) => normalize(task.label) === wanted);
    if (hit) return hit.need;
  }
  return null;
}

export const taskSchedules = (label: string, niche: Niche): boolean => taskNeed(label, niche)?.kind === "schedule" || /\b(agend|marc)/.test(normalize(label));
export const taskTalksPrice = (label: string): boolean => /(preco|valor|orcamento)/.test(normalize(label));

/** Atalhos de cada pergunta. Botões são atalho, nunca a única saída. */
export const SHORTCUTS: Record<QuestionCode, string[]> = {
  B1: ["Atender e agendar", "Confirmar horários", "Retomar quem sumiu", "Qualificar e passar para a equipe", "Receber currículos", "Uma campanha", "Outra coisa"],
  B2: ["Todos que escreverem", "Só um público", "Número que já uso", "Outro número"],
  B3: [], // as tarefas da função, via defaultTasks, mais "Só isso"
  B4: ["Marcar direto", "Anotar e avisar"],
  B5: ["Passa o valor", "Só \"a partir de\"", "Não fala de preço", "Depende do serviço"],
  B6: [], // itens do nicho, via suggestedAsk
  B7: [], // gatilhos do nicho, via suggestedTriggers
  B8: ["Dia e noite", "Só no horário da empresa", "Só fora do horário"],
  B9: ["Não", "Escrever", "Enviar arquivo"],
  B10: ["Formal", "Próxima", "Descontraída"],
};

const TASKS_ONLY = "Só isso";
export const B3_CLOSING_SHORTCUT = TASKS_ONLY;

/** B6: itens sugeridos por nicho (até 5). Funções sem o público final (currículos) têm lista própria. */
export function suggestedAsk(niche: Niche, role: AgentFunction | null): string[] {
  if (role === "curriculos") return ["Nome", "Vaga de interesse", "Cidade", "Currículo (arquivo)"];
  if (niche === "odontologia") return ["Tratamento de interesse", "Convênio", "Melhor dia e período", "Como conheceu a clínica"];
  if (niche === "imobiliaria") return ["Região", "Faixa de valor", "Número de quartos", "Prazo para mudar", "Financiamento ou garantia"];
  return ["Nome", "O que procura", "Cidade", "Prazo"];
}

/** Gatilhos que a B7 já sugere. Os marcados de fábrica vêm em `locked`. */
export const PERSON_REQUEST_TRIGGER = "Pediu para falar com uma pessoa";
export const URGENCY_TRIGGER = "Dor forte, sangramento ou trauma";
export const VALUE_PROPOSAL_TRIGGER = "Proposta de valor";

export function suggestedTriggers(niche: Niche): { suggested: string[]; locked: string[] } {
  if (niche === "odontologia") {
    return { suggested: [PERSON_REQUEST_TRIGGER, URGENCY_TRIGGER, "Reclamação", "Pedido de desconto", "Dúvida que ele não sabe"], locked: [PERSON_REQUEST_TRIGGER, URGENCY_TRIGGER] };
  }
  if (niche === "imobiliaria") {
    return { suggested: [PERSON_REQUEST_TRIGGER, VALUE_PROPOSAL_TRIGGER, "Reclamação", "Pedido de desconto", "Dúvida que ele não sabe"], locked: [PERSON_REQUEST_TRIGGER] };
  }
  return { suggested: [PERSON_REQUEST_TRIGGER, "Reclamação", "Pedido de desconto", "Dúvida que ele não sabe"], locked: [PERSON_REQUEST_TRIGGER] };
}

/** Textos das perguntas. {x} é preenchido por quem monta a fala. */
export function questionText(code: QuestionCode, niche: Niche): string {
  const slotName = niche === "odontologia" ? "consulta ou avaliação" : niche === "imobiliaria" ? "visita ao imóvel" : "horário ou reserva";
  const texts: Record<QuestionCode, string> = {
    B1: "O que este agente vai fazer?",
    B2: "Quem ele atende, e em qual WhatsApp?",
    B3: "Então ele vai fazer estas tarefas. Falta alguma coisa?",
    B4: `Ele pode marcar ${slotName} direto ou só anota e a equipe confirma?`,
    B5: niche === "odontologia"
      ? "O que ele pode falar de preço? Isso inclui o valor da avaliação."
      : niche === "imobiliaria"
        ? "O que ele pode falar de preço? Valor do imóvel, condomínio e IPTU; ele nunca negocia."
        : "O que ele pode falar de preço?",
    B6: "O que ele precisa perguntar para a pessoa?",
    B7: "Quando ele chama alguém da equipe, e quem?",
    B8: "Em que horário ele responde?",
    B9: "Tem algo que só ele precisa saber, ou que nunca deve dizer?",
    B10: "Qual destas respostas parece mais com vocês? E como ele vai se chamar?",
  };
  return texts[code];
}

export const NO_CALENDAR_LIMIT =
  "Ainda não consigo marcar direto na sua agenda. O agente anota o melhor dia e horário e avisa sua equipe para confirmar. Pode ser assim?";

export const MISSING_PRICES_TEXT = "Seu cadastro ainda não tem os valores dos serviços. Me diga o que ele pode falar e eu guardo os valores no cadastro da empresa.";

/** Rótulo curto de cada pergunta, para a lista "falta configurar". */
export const QUESTION_LABELS: Record<QuestionCode, string> = {
  B1: "O que o agente faz",
  B2: "Quem o agente atende",
  B3: "As tarefas do agente",
  B4: "Se ele marca direto ou só anota",
  B5: "O que ele pode falar de preço",
  B6: "O que ele pergunta para a pessoa",
  B7: "Quando ele chama alguém da equipe",
  B8: "Em que horário ele responde",
  B9: "O que só ele sabe ou nunca diz",
  B10: "O nome e o jeito de falar",
};

/**
 * Dores do Perfil (A9) e a função que o Fluxo B sugere para cada uma
 * (SPEC "Dores, medidas e agente sugerido"). A chave é o texto da dor, sem acento e em minúsculas.
 */
type PainRow = { pain: string; role: AgentFunction; note?: string };

const PAINS: Record<Niche, PainRow[]> = {
  odontologia: [
    { pain: "Pacientes faltam", role: "confirmar_horarios" },
    { pain: "Contato não agenda", role: "atender_agendar" },
    { pain: "Paciente some depois do orçamento", role: "retomar" },
    { pain: "Demora pra responder", role: "atender_agendar" },
    { pain: "Não sei de onde vêm os pacientes", role: "atender_agendar", note: "registrando a origem" },
  ],
  imobiliaria: [
    { pain: "Contato demora pra ser atendido", role: "atender_agendar" },
    { pain: "Contato de portal ruim", role: "qualificar" },
    { pain: "Corretor não dá retorno", role: "qualificar", note: "com prazo" },
    { pain: "Cliente não aparece na visita", role: "confirmar_horarios" },
    { pain: "Não sei quantos contatos perco", role: "qualificar" },
  ],
  outro: [
    { pain: "Demora pra responder", role: "atender_agendar" },
    { pain: "Contato não vira cliente", role: "qualificar" },
    { pain: "Cliente some depois do orçamento", role: "retomar" },
    { pain: "Cliente falta ao horário", role: "confirmar_horarios" },
    { pain: "Não sei de onde vêm os clientes", role: "atender_agendar", note: "registrando a origem" },
  ],
};

export type PainSuggestion = { role: AgentFunction; label: string; note?: string };

/** Função sugerida para a dor principal. `null` se a dor não está na tabela (aí o dono escolhe). */
export function suggestFunctionByPain(niche: Niche, pain: string | null | undefined): PainSuggestion | null {
  if (!pain) return null;
  const wanted = normalize(pain);
  const key = niche === "odontologia" || niche === "imobiliaria" ? niche : "outro";
  const row = PAINS[key].find((item) => normalize(item.pain) === wanted);
  return row ? { role: row.role, label: FUNCTION_LABELS[row.role], note: row.note } : null;
}
