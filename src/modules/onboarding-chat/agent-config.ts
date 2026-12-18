/**
 * Traduz a ficha na configuração do agente e no resumo que o cliente aprova.
 * Só regra, sem banco: `apply.ts` lê, chama aqui e grava.
 *
 * Tudo que o agente precisa saber vai para dentro de `PersonaAnswers` (e não
 * para a base de conhecimento, que depende de embeddings): assim aparece em
 * /agentes e sobrevive a uma edição da persona por lá.
 */
import { formatBRL } from "@/lib/format";
import { ACTION_BY_KEY, type ActionKey } from "@/modules/agent-engine/actions";
import type { PersonaAnswers } from "@/modules/agent-engine/persona";
import { MAX_GROUP_REASON } from "@/modules/agent-engine/handoff-config";
import { parseScheduleConfig, type ScheduleConfig } from "@/modules/scheduling/config";
import { emptyWeek } from "@/modules/scheduling/weekly-availability";
import {
  WEEKDAYS,
  audienceOf,
  fieldByKey,
  fixedLimitOf,
  formatFieldValue,
  formatHours,
  placeOf,
  type BusinessHours,
  type FieldKey,
  type Niche,
  type ProfileValues,
  type Service,
} from "@/modules/agent-profile/fields";

export type Knowledge = { question: string; answer: string };

export type AgentSummary = {
  agentName: string;
  /** Obrigatórios que ainda faltam; com algum, não dá para criar. */
  missing: string[];
  items: { label: string; value: string }[];
  abilities: { label: string; description: string }[];
  leftOut: { label: string; reason: string }[];
  notices: string[];
};

/** Perguntas ensinadas que cabem nas instruções (as mais novas primeiro). */
const MAX_KNOWLEDGE_CHARS = 12_000;

const OBJECTIVES: Record<string, string> = {
  agendar: "Agendar um horário",
  qualificar: "Entender o que a pessoa precisa e passar para a equipe",
  duvidas: "Tirar dúvidas sobre o serviço",
};

const URGENCY: Record<string, string> = {
  no_dia: "Urgência: a clínica atende no mesmo dia.",
  encaixe: "Urgência: a clínica encaixa quando há espaço. Não prometa horário no mesmo dia.",
  equipe: "Urgência: quem decide é a equipe. Não prometa horário nem diga se há encaixe.",
  nao_atende: "Urgência: a clínica não atende urgências. Oriente a procurar um serviço de urgência.",
};

/** Um valor vindo da ficha nunca abre linha nova (viraria outra regra). */
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

const labelOf = (key: FieldKey, item: string, niche: Niche) => fieldByKey(key, niche)?.options?.find((o) => o.value === item)?.label ?? oneLine(item);

const list = (values: ProfileValues, key: FieldKey) => (Array.isArray(values[key]) ? (values[key] as string[]) : []);

/** Quando chamar a equipe, contando a urgência que a clínica quer atender com uma pessoa. */
function handoffTriggers(values: ProfileValues): string[] {
  const rules = list(values, "handoffRules");
  return values.urgency === "equipe" && !rules.includes("urgencia") ? [...rules, "urgencia"] : rules;
}

/** O que não foi confirmado pelo cliente não chega ao agente. */
export function confirmedValues(values: ProfileValues, unconfirmed: readonly string[]): ProfileValues {
  return Object.fromEntries(Object.entries(values).filter(([key]) => !unconfirmed.includes(key)));
}

/** Na ordem de prioridade para caber no plano: agendar, chamar a equipe, o resto. */
export function wantedActions(values: ProfileValues): ActionKey[] {
  const tasks = list(values, "tasks");
  const goal = values.goal;
  // Imobiliária: quem marca a visita é o agente ou o corretor.
  const wanted: (ActionKey | false)[] = [
    (tasks.includes("agendar") || goal === "agendar" || values.visits === "agenda") && "schedule_meeting",
    (handoffTriggers(values).length > 0 || goal === "qualificar" || values.visits === "corretor") && "handoff_human",
    (tasks.includes("qualificar") || goal === "qualificar") && "disqualify_lead",
  ];
  return wanted.filter((key): key is ActionKey => Boolean(key));
}

export const enabledActions = (values: ProfileValues, limit: number) => wantedActions(values).slice(0, Math.max(0, limit));

/** A resposta escrita pelo cliente num campo de opções, quando não é nenhuma delas. */
function ownRule(values: ProfileValues, key: FieldKey, niche: Niche): string {
  const value = oneLine(String(values[key] ?? ""));
  return fieldByKey(key, niche)?.options?.some((o) => o.value === value) ? "" : value;
}

function priceRule(values: ProfileValues, niche: Niche): string {
  const where = niche !== "odontologia" || values.evaluation === "nao_fazemos" ? "pela equipe" : "na avaliação";
  const own = ownRule(values, "canQuotePrice", niche);
  if (own) {
    return `Sobre preços, a regra ${placeOf(niche)} é: “${own}”. Siga exatamente essa regra; se ela não deixar claro que pode, não informe. Nunca informe um valor que não esteja escrito nestas instruções.`;
  }
  if (values.canQuotePrice === "sim") return "Pode informar os valores escritos nestas instruções. Nunca informe um valor que não esteja escrito aqui.";
  if (values.canQuotePrice === "a_partir_de") {
    return `Ao falar de preço, diga sempre “a partir de” antes do valor escrito nestas instruções, e que o valor final é definido ${where}.`;
  }
  return `Nunca informe preços, faixas nem estimativas, mesmo que insistam: diga que os valores são passados ${where}.`;
}

function clinicFacts(values: ProfileValues, knowledge: readonly Knowledge[], niche: Niche): string {
  const quotes = values.canQuotePrice === "sim" || values.canQuotePrice === "a_partir_de" || Boolean(ownRule(values, "canQuotePrice", niche));
  const labelOf_ = (key: FieldKey, item: string) => labelOf(key, item, niche);
  const lines: string[] = [];
  const add = (label: string, text: string) => text && lines.push(`- ${label}: ${oneLine(text)}`);

  add("O que a empresa faz", String(values.businessType ?? ""));
  if (values.operation) add("Operação", labelOf_("operation", String(values.operation)));
  add("Tipos de imóvel", list(values, "propertyTypes").map((t) => labelOf_("propertyTypes", t)).join(", "));
  add("Regiões atendidas", list(values, "regions").join("; "));
  add("Endereço", String(values.address ?? ""));
  if (values.businessHours) add("Horário de atendimento", formatHours(values.businessHours as BusinessHours));
  const services = (values.services ?? []) as Service[];
  // Sem permissão para falar preço, o valor nem entra nas instruções.
  add("Serviços", services.map((s) => (quotes && s.priceCents != null ? `${s.name} (${formatBRL(s.priceCents)})` : s.name)).join("; "));
  add("Tratamentos principais", list(values, "treatments").map((t) => labelOf_("treatments", t)).join(", "));
  if (values.attendance) add("Atendimento", labelOf_("attendance", String(values.attendance)));
  if (niche === "odontologia" && values.attendance !== "particular") add("Convênios aceitos", list(values, "insurances").join(", "));
  if (values.evaluation === "gratuita") add("Avaliação", "gratuita");
  if (values.evaluation === "nao_fazemos") add("Avaliação", "a clínica não faz avaliação separada");
  if (values.evaluation === "paga") {
    const price = values.evaluationPriceCents as number | undefined;
    add("Avaliação", quotes && price ? `paga, ${formatBRL(price)}` : "paga");
  }
  add("Avaliação", ownRule(values, "evaluation", niche));
  add("Formas de pagamento", list(values, "payment").map((p) => labelOf_("payment", p)).join(", "));
  add("Dentistas", list(values, "dentists").join("; "));
  if (URGENCY[String(values.urgency)]) lines.push(`- ${URGENCY[String(values.urgency)]}`);
  else add("Urgência", ownRule(values, "urgency", niche));

  const taught: string[] = [];
  let size = 0;
  const seen = new Set<string>();
  // De trás para frente: a correção mais nova vence a antiga sobre a mesma pergunta.
  for (const item of [...knowledge].reverse()) {
    const question = oneLine(item.question).slice(0, 500);
    const key = question.toLowerCase();
    if (!question || seen.has(key)) continue;
    seen.add(key);
    const entry = `- Pergunta: ${question}\n  Resposta: ${oneLine(item.answer).slice(0, 1000)}`;
    size += entry.length;
    if (size > MAX_KNOWLEDGE_CHARS) break;
    taught.unshift(entry);
  }

  return [
    "tirar dúvidas e conduzir o atendimento com as informações abaixo, que valem como base de conhecimento",
    "",
    `Informações ${placeOf(niche)}:`,
    ...lines,
    ...(taught.length ? ["", `Perguntas e respostas ensinadas ${niche === "odontologia" ? "pela clínica" : niche === "imobiliaria" ? "pela imobiliária" : "pela empresa"} (siga estas respostas):`, ...taught] : []),
  ].join("\n");
}

const BOOKING: Record<Niche, string> = { odontologia: "consultas", imobiliaria: "visitas", outro: "horários" };

function rules(values: ProfileValues, actions: readonly ActionKey[], niche: Niche): string {
  const triggers = handoffTriggers(values).map((r) => labelOf("handoffRules", r, niche).toLowerCase());
  const tasks = list(values, "tasks");
  const custom = tasks.filter((t) => !fieldByKey("tasks", niche)?.options?.some((o) => o.value === t)).map(oneLine);
  const asks = list(values, "leadQualification").map((q) => labelOf("leadQualification", q, niche).toLowerCase());
  return [
    fixedLimitOf(niche) ?? "",
    priceRule(values, niche),
    asks.length ? `Para entender o que a pessoa procura, descubra aos poucos, uma pergunta por vez: ${asks.join(", ")}.` : "",
    values.visits === "corretor" ? "Você não marca visitas: quando a pessoa quiser visitar um imóvel, passe a conversa para um corretor." : "",
    triggers.length
      ? actions.includes("handoff_human")
        ? `Chame a equipe (transfira a conversa) nestes casos: ${triggers.join(", ")}.`
        : `Nestes casos, avise que alguém da equipe vai continuar o atendimento: ${triggers.join(", ")}.`
      : "",
    actions.includes("schedule_meeting") || values.visits === "corretor"
      ? ""
      : `Você não marca ${BOOKING[niche]}: anote o dia e o período que a pessoa prefere e diga que a equipe confirma o horário.`,
    custom.length ? `${niche === "odontologia" ? "A clínica" : niche === "imobiliaria" ? "A imobiliária" : "A empresa"} também pede que você ajude com: ${custom.join("; ")}.` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** O ramo que o agente diz atender. Em "outro", o que a empresa contou na conversa. */
function sectorOf(values: ProfileValues, niche: Niche): string {
  if (niche === "odontologia") return "clínica odontológica";
  if (niche === "imobiliaria") return "imobiliária";
  return oneLine(String(values.businessType ?? "")).slice(0, 120) || "empresa";
}

export function personaFromProfile(
  values: ProfileValues,
  knowledge: readonly Knowledge[],
  businessName: string,
  actions: readonly ActionKey[],
  niche: Niche,
): PersonaAnswers {
  return {
    agentName: String(values.agentName ?? "").trim(),
    businessName: businessName.trim(),
    sector: sectorOf(values, niche),
    tone: labelOf("tone", String(values.tone ?? ""), niche),
    writingStyle: "mensagens curtas de WhatsApp, uma pergunta por vez",
    offer: clinicFacts(values, knowledge, niche),
    avoid: rules(values, actions, niche),
    objective: OBJECTIVES[String(values.goal)] ?? ownRule(values, "goal", niche),
  };
}

/**
 * Grade da agenda a partir do horário da ficha. Lembretes e confirmações saem
 * desligados: nada é enviado ao paciente sem o dono ligar em /agentes.
 */
export function scheduleFromProfile(values: ProfileValues, current: unknown, niche: Niche = "odontologia"): ScheduleConfig {
  const base = parseScheduleConfig(current);
  const off = { ...base, reminderEnabled: false, clinicorpQrEnabled: false };
  const hours = (values.businessHours ?? {}) as BusinessHours;
  const week = emptyWeek();
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const open: string[] = [];
  const close: string[] = [];
  WEEKDAYS.forEach(({ value }, index) => {
    const day = hours[value];
    if (!day) return;
    // A grade começa no domingo; a ficha, na segunda.
    week[(index + 1) % 7] = [{ start: minutes(day.open), end: minutes(day.close) }];
    open.push(day.open);
    close.push(day.close);
  });
  if (!open.length) return off;
  const address = oneLine(String(values.address ?? ""));
  return {
    ...off,
    weeklyAvailability: week,
    workdays: week.flatMap((ranges, day) => (ranges.length ? [day] : [])),
    startTime: open.sort()[0]!,
    endTime: close.sort().at(-1)!,
    breaks: [],
    // Com preposição porque o `{{local}}` do lembrete entra solto na frase.
    location: address ? `${niche === "odontologia" ? "na clínica" : niche === "imobiliaria" ? "na imobiliária" : "no local"} (${address})`.slice(0, 200) : base.location,
  };
}

export const handoffReason = (values: ProfileValues, niche: Niche): string =>
  handoffTriggers(values).map((r) => labelOf("handoffRules", r, niche).toLowerCase()).join(", ").slice(0, MAX_GROUP_REASON);

const SUMMARY_FIELDS: FieldKey[] = ["agentName", "tone", "goal", "canQuotePrice", "businessHours", "handoffRules"];

export function summarize(input: {
  niche: Niche;
  values: ProfileValues;
  unconfirmed: readonly string[];
  missing: string[];
  knowledgeCount: number;
  actionLimit: number;
  clinicorp: boolean;
}): AgentSummary {
  const { niche } = input;
  const values = confirmedValues(input.values, input.unconfirmed);
  const wanted = wantedActions(values);
  const enabled = enabledActions(values, input.actionLimit);
  const tasks = list(values, "tasks");

  const leftOut: AgentSummary["leftOut"] = wanted
    .filter((key) => !enabled.includes(key))
    .map((key) => ({ label: ACTION_BY_KEY[key].label, reason: `Seu plano permite ${input.actionLimit} ações ativas.` }));
  if (tasks.includes("confirmar_consulta")) {
    leftOut.push({ label: labelOf("tasks", "confirmar_consulta", niche), reason: "Lembretes e confirmações ficam desligados até você ligar em Agentes." });
  }
  for (const task of ["recuperar_orcamento", "pos_atendimento"]) {
    if (tasks.includes(task)) leftOut.push({ label: labelOf("tasks", task, niche), reason: "Envia mensagem sozinho: ligue o follow-up em Agentes depois de revisar os textos." });
  }
  for (const key of input.unconfirmed) {
    const field = fieldByKey(key, niche);
    if (field && input.values[field.key] != null) leftOut.push({ label: field.label, reason: "Falta confirmar na ficha." });
  }

  const items = SUMMARY_FIELDS.flatMap((key) => {
    const field = fieldByKey(key, niche);
    const value = field ? formatFieldValue(field, values[key]) : "";
    return field && value ? [{ label: field.label, value }] : [];
  });
  const fixedLimit = fixedLimitOf(niche);
  if (fixedLimit) items.push({ label: "Limite fixo", value: fixedLimit });
  if (input.knowledgeCount) {
    items.push({ label: "Perguntas ensinadas", value: String(input.knowledgeCount) });
  }

  const notices = [`Nenhuma mensagem é enviada aos ${audienceOf(niche)} por iniciativa do agente. Ele só passa a atender quando você ativar.`];
  if (input.clinicorp && enabled.includes("schedule_meeting")) {
    notices.push("Seu Clinicorp está conectado: o que o agente marcar vai para a agenda de lá.");
  }
  const separations = list(values, "separations").filter((s) => s !== "nenhuma");
  if (separations.length) notices.push("Este é o agente principal. Os atendimentos separados você configura depois, em Agentes.");

  return {
    agentName: String(values.agentName ?? ""),
    missing: input.missing,
    items,
    abilities: enabled.map((key) => ({ label: ACTION_BY_KEY[key].label, description: ACTION_BY_KEY[key].outcome ?? ACTION_BY_KEY[key].description })),
    leftOut,
    notices,
  };
}
