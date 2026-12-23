/**
 * Campos da ficha do agente. Tela, servidor e IA leem esta lista, então um campo
 * novo é um item aqui. Importável por client component.
 *
 * Um roteiro por nicho (docs/SDD/onboarding-conversacional.md): clínica
 * odontológica, imobiliária e "outro", que começa descobrindo o que a empresa faz.
 */
import { formatBRL } from "@/lib/format";

export type Option = { value: string; label: string };

export const WEEKDAYS = [
  { value: "seg", label: "Seg" },
  { value: "ter", label: "Ter" },
  { value: "qua", label: "Qua" },
  { value: "qui", label: "Qui" },
  { value: "sex", label: "Sex" },
  { value: "sab", label: "Sáb" },
  { value: "dom", label: "Dom" },
] as const;

export type Weekday = (typeof WEEKDAYS)[number]["value"];
export type BusinessHours = Partial<Record<Weekday, { open: string; close: string }>>;
export type Service = { name: string; priceCents?: number };

export type FieldKind =
  | "text"
  | "choice"
  /** Várias opções; também aceita texto que não está na lista. */
  | "multi"
  | "list"
  | "services"
  | "hours"
  | "money";

/** Roteiro da ficha. Segmento fora da lista (inclusive os antigos) cai em "outro". */
export type Niche = "odontologia" | "imobiliaria" | "outro";

export const nicheOf = (segment: string | null | undefined): Niche =>
  segment === "odontologia" || segment === "imobiliaria" ? segment : "outro";

export type FieldKey =
  | "businessType"
  | "tasks"
  | "separations"
  | "address"
  | "businessHours"
  | "services"
  | "attendance"
  | "insurances"
  | "treatments"
  | "evaluation"
  | "evaluationPriceCents"
  | "urgency"
  | "dentists"
  | "payment"
  | "operation"
  | "propertyTypes"
  | "regions"
  | "leadQualification"
  | "visits"
  | "leadDistribution"
  | "agentName"
  | "tone"
  | "canQuotePrice"
  | "goal"
  | "handoffRules";

/**
 * `discovery`: ajuda a conhecer o cliente e é o que o onboarding pergunta.
 * `agent`: configura o agente e é coletado depois, no primeiro agente
 * (docs/SDD/assistente-de-agente.md). Os valores dos dois ficam na mesma ficha.
 */
export type FieldPhase = "discovery" | "agent";

export type FieldDef = {
  key: FieldKey;
  phase: FieldPhase;
  label: string;
  kind: FieldKind;
  /** Como a IA pergunta; também é o texto de ajuda no editor. */
  question: string;
  options?: Option[];
  /** `multi` que só aceita as opções da lista. */
  closed?: boolean;
  required: boolean;
  /** Obrigatório só quando outro campo tem certo valor. */
  requiredWhen?: { key: FieldKey; in: string[] };
  /** A IA só grava depois de o cliente confirmar. */
  sensitive?: boolean;
  /** Guardado em `nicheFields`, não em coluna própria. */
  niche?: boolean;
};

/** Só estes o onboarding pergunta; o resto da ficha é do primeiro agente. */
const DISCOVERY_KEYS: readonly FieldKey[] = ["businessType", "tasks", "separations", "attendance", "treatments", "operation", "propertyTypes"];

/** `phase` sai da lista acima: um lugar só decide o que é descoberta. */
type Draft = Omit<FieldDef, "phase">;

const opts = (...pairs: [string, string][]): Option[] => pairs.map(([value, label]) => ({ value, label }));

/** Na ordem preferida da conversa. */
function build(niche: Niche): readonly FieldDef[] {
  // Primeiro o negócio; a necessidade (tarefas e separações) vem depois de conhecê-lo.
  const late = (key: FieldKey) => (key === "tasks" || key === "separations" ? 1 : 0);
  return draft(niche)
    .map((field) => ({ ...field, phase: DISCOVERY_KEYS.includes(field.key) ? ("discovery" as const) : ("agent" as const) }))
    .sort((a, b) => late(a.key) - late(b.key));
}

function draft(niche: Niche): readonly Draft[] {
  const odonto = niche === "odontologia";
  const imob = niche === "imobiliaria";
  const who = odonto ? "pacientes" : "clientes";
  const place = odonto ? "da clínica" : imob ? "da imobiliária" : "da empresa";

  const tasks: Draft = {
    key: "tasks", label: "O que o agente vai fazer", kind: "multi", required: true, niche: true, question: "O que você quer que o agente faça?",
    options: odonto
      ? opts(
          ["tirar_duvidas", "Tirar dúvidas"], ["agendar", "Agendar consultas"], ["confirmar_consulta", "Confirmar consultas e reduzir faltas"],
          ["recuperar_orcamento", "Retomar quem sumiu depois do orçamento"], ["qualificar", "Qualificar contatos novos"], ["pos_atendimento", "Pós-consulta e retorno"],
        )
      : imob
        ? opts(
            ["tirar_duvidas", "Tirar dúvidas sobre os imóveis"], ["agendar", "Agendar visitas"], ["confirmar_consulta", "Confirmar visitas e reduzir faltas"],
            ["recuperar_orcamento", "Retomar quem parou de responder"], ["qualificar", "Qualificar contatos novos"],
          )
        : opts(
            ["tirar_duvidas", "Tirar dúvidas"], ["agendar", "Agendar horários"], ["confirmar_consulta", "Confirmar horários e reduzir faltas"],
            ["recuperar_orcamento", "Retomar quem sumiu depois do orçamento"], ["qualificar", "Qualificar contatos novos"], ["pos_atendimento", "Pós-venda e retorno"],
          ),
  };
  const separations: Draft = {
    key: "separations", label: "Atendimentos separados", kind: "multi", closed: true, required: true, niche: true,
    question: "Algum atendimento precisa ficar separado do principal?",
    options: opts(["nenhuma", "Não, é um atendimento só"], ["unidade", "Outra unidade com número próprio"], ["campanha", "Uma campanha com atendimento diferente"], ["outro_publico", `Outro público, que não são ${who}`]),
  };
  const address: Draft = { key: "address", label: "Endereço", kind: "text", required: true, question: `Qual o endereço ${place}?` };
  const businessHours: Draft = { key: "businessHours", label: "Horário de atendimento", kind: "hours", required: true, question: "Em que dias e horários vocês atendem?" };
  const services: Draft = odonto
    ? { key: "services", label: "Serviços", kind: "services", required: true, question: "Quais serviços vocês oferecem? Se quiser, com o preço." }
    : imob
      ? { key: "services", label: "Serviços", kind: "services", required: true, question: "Quais serviços vocês oferecem? Por exemplo: venda, locação, administração de imóveis." }
      : { key: "services", label: "Serviços e produtos", kind: "services", required: true, question: "Quais serviços ou produtos vocês oferecem? Se quiser, com o preço." };
  const payment: Draft = {
    key: "payment", label: "Pagamento", kind: "multi", required: false, niche: true, question: "Quais formas de pagamento vocês aceitam?",
    options: opts(["pix", "Pix"], ["cartao", "Cartão"], ["parcelamento", "Parcelamento"], ["boleto", "Boleto"]),
  };
  const common: Draft[] = [
    { key: "agentName", label: "Nome do agente", kind: "text", required: true, question: "Como seu agente vai se chamar?" },
    {
      key: "tone", label: "Tom de voz", kind: "choice", required: true, question: `Como vocês falam com os ${who}?`,
      options: opts(["formal", "Formal"], ["proximo", "Próximo e educado"], ["descontraido", "Descontraído"]),
    },
    {
      key: "canQuotePrice", label: "Pode falar preço", kind: "choice", required: true, sensitive: true, question: "O agente pode passar valores?",
      options: opts(["sim", "Sim"], ["a_partir_de", "Só “a partir de”"], ["nao", odonto ? "Não, só na avaliação" : "Não, só com a equipe"]),
    },
    {
      key: "goal", label: "Objetivo da conversa", kind: "choice", required: true, sensitive: true, question: "Qual o objetivo principal do agente?",
      options: opts(["agendar", imob ? "Agendar visitas" : "Agendar"], ["qualificar", "Qualificar e passar pra equipe"], ["duvidas", "Tirar dúvidas"]),
    },
    {
      key: "handoffRules", label: "Chamar a equipe quando", kind: "multi", required: true, sensitive: true, question: "Quando o agente deve chamar alguém da equipe?",
      options: opts(["reclamacao", "Reclamação"], ["urgencia", "Urgência"], ["pedido_humano", "Pedido de falar com alguém"], ["negociacao", "Negociação de valor"]),
    },
  ];
  const shared: Shared = { tasks, separations, address, businessHours, services, payment, common };
  if (imob) return imobiliariaFields(shared);

  if (!odonto) {
    return [
      { key: "businessType", label: "O que a empresa faz", kind: "text", required: true, niche: true, question: "O que a sua empresa faz e quem são os seus clientes?" },
      tasks,
      separations,
      address,
      businessHours,
      services,
      payment,
      ...common,
    ];
  }

  return odontologiaFields(shared);
}

type Shared = { tasks: Draft; separations: Draft; address: Draft; businessHours: Draft; services: Draft; payment: Draft; common: Draft[] };

function imobiliariaFields({ tasks, separations, address, businessHours, services, common }: Shared): readonly Draft[] {
  return [
    tasks,
    separations,
    {
      key: "operation", label: "Operação", kind: "choice", required: true, niche: true, question: "Vocês trabalham com venda, locação ou os dois?",
      options: opts(["venda", "Venda"], ["locacao", "Locação"], ["ambos", "Venda e locação"]),
    },
    {
      key: "propertyTypes", label: "Tipos de imóvel", kind: "multi", required: true, niche: true, question: "Com que tipos de imóvel vocês trabalham?",
      options: opts(["residencial", "Residencial"], ["comercial", "Comercial"], ["alto_padrao", "Alto padrão"], ["popular_mcmv", "Popular/MCMV"], ["rural", "Rural"]),
    },
    { key: "regions", label: "Regiões atendidas", kind: "list", required: true, niche: true, question: "Em quais cidades e bairros vocês atuam?" },
    address,
    businessHours,
    services,
    {
      key: "leadQualification", label: "O que perguntar ao contato", kind: "multi", required: true, niche: true,
      question: "O que o agente deve perguntar para entender o que a pessoa procura?",
      options: opts(["faixa_preco", "Faixa de preço"], ["bairro", "Bairro ou região"], ["quartos", "Número de quartos"], ["financiamento", "Se vai financiar"], ["prazo", "Prazo para mudar"]),
    },
    {
      key: "visits", label: "Visitas", kind: "choice", required: true, niche: true, question: "Quando alguém quer visitar um imóvel, o que o agente faz?",
      options: opts(["agenda", "O agente agenda a visita"], ["corretor", "Passa para um corretor"]),
    },
    {
      key: "leadDistribution", label: "Distribuição dos contatos", kind: "choice", required: false, niche: true, question: "Como os contatos são divididos entre os corretores?",
      options: opts(["rodizio", "Rodízio"], ["regiao", "Por região"], ["mesmo", "Sempre o mesmo corretor"]),
    },
    ...common,
  ];
}

function odontologiaFields({ tasks, separations, address, businessHours, services, payment, common }: Shared): readonly Draft[] {
  return [
    // A necessidade vem antes da ficha: é dela que sai quantos agentes são (`agent-plan.ts`).
    tasks,
    separations,
    address,
    businessHours,
    services,
    {
      key: "attendance", label: "Atendimento", kind: "choice", required: true, niche: true, question: "Vocês atendem particular, convênio ou os dois?",
      options: opts(["particular", "Só particular"], ["misto", "Particular e convênio"], ["convenio", "Mais convênio"]),
    },
    {
      key: "insurances", label: "Convênios aceitos", kind: "list", required: false, niche: true, question: "Quais convênios vocês aceitam?",
      requiredWhen: { key: "attendance", in: ["misto", "convenio"] },
    },
    {
      key: "treatments", label: "Tratamentos principais", kind: "multi", required: true, niche: true, question: "Quais são os tratamentos principais?",
      options: opts(["implante", "Implante"], ["ortodontia", "Ortodontia"], ["estetica", "Estética/lentes"], ["clinica_geral", "Clínico geral"], ["harmonizacao", "Harmonização"]),
    },
    {
      key: "evaluation", label: "Avaliação", kind: "choice", required: true, niche: true, question: "A avaliação é gratuita, paga ou vocês não fazem?",
      options: opts(["gratuita", "Gratuita"], ["paga", "Paga"], ["nao_fazemos", "Não fazemos"]),
    },
    {
      key: "evaluationPriceCents", label: "Valor da avaliação", kind: "money", required: false, niche: true, question: "Quanto custa a avaliação?",
      requiredWhen: { key: "evaluation", in: ["paga"] },
    },
    {
      key: "urgency", label: "Urgência odontológica", kind: "choice", required: true, niche: true, question: "E quando chega uma urgência?",
      options: opts(["no_dia", "Atendemos no dia"], ["encaixe", "Encaixe quando der"], ["equipe", "Passa para a equipe"], ["nao_atende", "Não atendemos"]),
    },
    { key: "dentists", label: "Dentistas", kind: "list", required: false, niche: true, question: "Quem são os dentistas e as especialidades?" },
    payment,
    ...common,
  ];
}

const FIELDS: Record<Niche, readonly FieldDef[]> = {
  odontologia: build("odontologia"),
  imobiliaria: build("imobiliaria"),
  outro: build("outro"),
};

const DISCOVERY: Record<Niche, readonly FieldDef[]> = {
  odontologia: FIELDS.odontologia.filter((f) => f.phase === "discovery"),
  imobiliaria: FIELDS.imobiliaria.filter((f) => f.phase === "discovery"),
  outro: FIELDS.outro.filter((f) => f.phase === "discovery"),
};

export const fieldsFor = (niche: Niche): readonly FieldDef[] => FIELDS[niche];

export const ODONTO_FIELDS = FIELDS.odontologia;

/** Limite fixo da clínica: aparece na ficha e vai para a IA, sem opção de mudar. */
export const ODONTO_FIXED_LIMIT = "O agente nunca dá diagnóstico nem orientação de tratamento.";

/** Só a clínica tem limite fixo (SDD). */
export const fixedLimitOf = (niche: Niche): string | null => (niche === "odontologia" ? ODONTO_FIXED_LIMIT : null);

export const fieldByKey = (key: string, niche: Niche): FieldDef | null => FIELDS[niche].find((field) => field.key === key) ?? null;

/** "da clínica", "da imobiliária", "da empresa". */
export const placeOf = (niche: Niche) => (niche === "odontologia" ? "da clínica" : niche === "imobiliaria" ? "da imobiliária" : "da empresa");

/** Quem o agente atende. */
export const audienceOf = (niche: Niche) => (niche === "odontologia" ? "pacientes" : "clientes");

export type ProfileValues = Partial<Record<FieldKey, unknown>>;

export type ProfileView = {
  /** Roteiro da conta: decide os campos, os textos e o que é obrigatório. */
  niche: Niche;
  /** Todos os valores gravados, de qualquer fase: a ficha lateral do onboarding mostra só os de descoberta. */
  values: ProfileValues;
  /** Preenchidos mas não confirmados: não contam como prontos. */
  unconfirmed: string[];
  /** Só a descoberta conta (`discoveryProgress`). */
  progress: number;
  /** Dos não confirmados, os que vieram do Clinicorp. */
  imported?: string[];
  /** Dos não confirmados, os lidos de um site, PDF ou foto enviados pelo cliente. */
  fromSource?: string[];
};

export const isFilled = (value: unknown): boolean =>
  value === 0 ||
  (Array.isArray(value) ? value.length > 0 : value && typeof value === "object" ? Object.keys(value).length > 0 : Boolean(value));

export const isRequired = (field: FieldDef, values: ProfileValues): boolean =>
  field.required || Boolean(field.requiredWhen?.in.includes(String(values[field.requiredWhen.key] ?? "")));

const isReady = (field: FieldDef, values: ProfileValues, unconfirmed: readonly string[]) =>
  isFilled(values[field.key]) && !unconfirmed.includes(field.key);

/** Obrigatórios que ainda faltam preencher ou confirmar. */
export const missingFields = (values: ProfileValues, unconfirmed: readonly string[], niche: Niche): FieldDef[] =>
  FIELDS[niche].filter((field) => isRequired(field, values) && !isReady(field, values, unconfirmed));

export function progressOf(values: ProfileValues, unconfirmed: readonly string[], niche: Niche): number {
  return percent(FIELDS[niche], values, unconfirmed);
}

function percent(fields: readonly FieldDef[], values: ProfileValues, unconfirmed: readonly string[]): number {
  const required = fields.filter((field) => isRequired(field, values));
  const ready = required.filter((field) => isReady(field, values, unconfirmed));
  return required.length ? Math.floor((ready.length / required.length) * 100) : 100;
}

/** Os campos que o onboarding pergunta, na ordem do roteiro. */
export const discoveryFields = (niche: Niche): readonly FieldDef[] => DISCOVERY[niche];

/** Obrigatórios da descoberta que ainda faltam preencher ou confirmar. */
export const missingDiscoveryFields = (values: ProfileValues, unconfirmed: readonly string[], niche: Niche): FieldDef[] =>
  DISCOVERY[niche].filter((field) => isRequired(field, values) && !isReady(field, values, unconfirmed));

/** Progresso do onboarding: só a descoberta conta. */
export const discoveryProgress = (values: ProfileValues, unconfirmed: readonly string[], niche: Niche): number =>
  percent(DISCOVERY[niche], values, unconfirmed);

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_ITEMS = 40;
const MAX_ITEM = 120;
/** R$ 1 milhão: acima disso é erro de unidade (reais no lugar de centavos). */
const MAX_CENTS = 100_000_000;

export type Parsed = { ok: true; value: unknown } | { ok: false; error: string };

const fail = (error: string): Parsed => ({ ok: false, error });
const cleanText = (value: unknown, max = MAX_ITEM): string => (typeof value === "string" ? value.trim().slice(0, max) : "");
const isCents = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_CENTS;

/** Aceita o `value` ou o rótulo da opção, que é o que a IA às vezes devolve. */
function optionValue(field: FieldDef, raw: string): string | null {
  const wanted = raw.trim().toLowerCase();
  return field.options?.find((o) => o.value === wanted || o.label.toLowerCase() === wanted)?.value ?? null;
}

function textList(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_ITEMS) return null;
  return [...new Set(raw.map((item) => cleanText(item)).filter(Boolean))];
}

/** Resposta com as palavras do cliente, quando nenhuma opção diz o mesmo. */
function ownWords(raw: unknown): string | null {
  const value = cleanText(raw, 200);
  return value.length >= 3 && !/^outr[oa]s?( coisa)?$/i.test(value) ? value : null;
}

/**
 * Valida o valor de um campo. Vazio é recusado: apagar é com `null`, só na ficha.
 * `custom` aceita, num campo de opções, uma resposta fora delas.
 */
export function parseFieldValue(field: FieldDef, raw: unknown, custom = false): Parsed {
  // Um "não" sem exceção sobre preço é o "Não" da lista, que mantém os valores
  // fora das instruções do agente.
  if (field.key === "canQuotePrice" && typeof raw === "string" && /^(não|nao|nunca|jamais)(?![\p{L}])/iu.test(raw.trim()) && !/(?<!\p{L})(só|mas|exceto|menos|salvo|a não ser)(?!\p{L})/iu.test(raw.replace(/só (na avaliação|pessoalmente|presencialmente|na consulta)/giu, ""))) {
    return { ok: true, value: "nao" };
  }
  switch (field.kind) {
    case "text": {
      const value = cleanText(raw, field.key === "agentName" ? 40 : 300);
      return value.length >= 2 ? { ok: true, value } : fail("Texto vazio ou curto demais.");
    }
    case "choice": {
      const value = typeof raw === "string" ? (optionValue(field, raw) ?? (custom ? ownWords(raw) : null)) : null;
      return value ? { ok: true, value } : fail(`Use um destes valores: ${field.options!.map((o) => o.value).join(", ")}.`);
    }
    case "multi": {
      const list = textList(raw);
      if (!list?.length) return fail("Envie uma lista com pelo menos um item.");
      const values = [...new Set(list.map((item) => optionValue(field, item) ?? item))];
      if (field.closed && !custom && values.some((item) => !field.options!.some((o) => o.value === item))) {
        return fail(`Use só estes valores: ${field.options!.map((o) => o.value).join(", ")}.`);
      }
      // "Nenhuma" junto de outra opção é contradição: vale a outra.
      return { ok: true, value: values.length > 1 ? values.filter((item) => item !== "nenhuma") : values };
    }
    case "list": {
      const list = textList(raw);
      return list?.length ? { ok: true, value: list } : fail("Envie uma lista com pelo menos um item.");
    }
    case "money":
      return isCents(raw) && raw > 0 ? { ok: true, value: raw } : fail("Envie o valor em centavos, número inteiro (R$ 150,00 = 15000).");
    case "services": {
      if (!Array.isArray(raw) || !raw.length || raw.length > MAX_ITEMS) return fail("Envie de 1 a 40 serviços.");
      const services: Service[] = [];
      for (const item of raw) {
        const { name, priceCents } = (typeof item === "string" ? { name: item } : (item ?? {})) as Partial<Service>;
        const clean = cleanText(name);
        if (!clean) return fail("Todo serviço precisa de nome.");
        if (priceCents != null && !isCents(priceCents)) return fail(`Preço de "${clean}" deve ser em centavos, número inteiro.`);
        services.push(priceCents == null ? { name: clean } : { name: clean, priceCents });
      }
      return { ok: true, value: services };
    }
    case "hours": {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail("Envie os horários por dia.");
      const hours: BusinessHours = {};
      for (const { value: day, label } of WEEKDAYS) {
        const range = (raw as BusinessHours)[day];
        if (!range) continue;
        if (!TIME.test(range.open) || !TIME.test(range.close)) return fail(`${label}: use o formato HH:MM.`);
        if (range.open >= range.close) return fail(`${label}: a abertura precisa ser antes do fechamento.`);
        hours[day] = { open: range.open, close: range.close };
      }
      return Object.keys(hours).length ? { ok: true, value: hours } : fail("Informe pelo menos um dia (seg, ter, qua, qui, sex, sab, dom).");
    }
  }
}

/** "Seg a Sex 08:00–18:00 · Sáb 08:00–12:00" */
export function formatHours(hours: BusinessHours): string {
  const groups: { from: string; to: string; range: string; last: number }[] = [];
  WEEKDAYS.forEach(({ value, label }, index) => {
    const day = hours[value];
    if (!day) return;
    const range = `${day.open}–${day.close}`;
    const previous = groups.at(-1);
    if (previous && previous.range === range && previous.last === index - 1) Object.assign(previous, { to: label, last: index });
    else groups.push({ from: label, to: label, range, last: index });
  });
  return groups.map((g) => `${g.from === g.to ? g.from : `${g.from} a ${g.to}`} ${g.range}`).join(" · ");
}

/** O valor em texto, para a ficha e para o resumo que a IA recebe. */
export function formatFieldValue(field: FieldDef, value: unknown): string {
  if (!isFilled(value)) return "";
  const label = (item: string) => field.options?.find((o) => o.value === item)?.label ?? item;
  switch (field.kind) {
    case "choice":
      return label(String(value));
    case "multi":
    case "list":
      return (value as string[]).map(label).join(", ");
    case "money":
      return formatBRL(value as number);
    case "services":
      return (value as Service[]).map((s) => (s.priceCents == null ? s.name : `${s.name} (${formatBRL(s.priceCents)})`)).join(", ");
    case "hours":
      return formatHours(value as BusinessHours);
    default:
      return String(value);
  }
}
