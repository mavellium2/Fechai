/**
 * Perguntas do /cadastro sobre o negócio, por tipo. Tela e servidor usam a
 * mesma lista e a mesma validação. Importável por client component.
 *
 * Os `value` ficam gravados em `Tenant.signupAnswers`: rótulo pode mudar,
 * valor não.
 */
import { OTHER_DETAIL_MAX, OTHER_VALUE } from "@/lib/br-lead";

export type Option = { value: string; label: string };

export type Question = {
  key: string;
  label: string;
  options: readonly Option[];
  /** Quantas opções dá para marcar. 1 = escolha única. */
  max: number;
  /** Só aparece quando a resposta de `key` é `value`. */
  when?: { key: string; value: string };
  /** Dá para pular: sem resposta não é erro. */
  optional?: boolean;
};

export type SignupFlow = {
  stepLabel: string;
  title: string;
  nameLabel: string;
  namePlaceholder: string;
  /** Perguntas da tela do negócio. */
  company: readonly Question[];
  /** Tela "Como vocês trabalham"; vazia = o fluxo termina na tela do negócio. */
  routine: readonly Question[];
};

export type Answers = Record<string, string | string[]>;

const single = (key: string, label: string, options: readonly Option[], when?: Question["when"]): Question => ({ key, label, options, max: 1, when });
const multi = (key: string, label: string, options: readonly Option[], max = options.length): Question => ({ key, label, options, max });
const options = (...pairs: [string, string][]): Option[] => pairs.map(([value, label]) => ({ value, label }));
const other: [string, string] = [OTHER_VALUE, "Outro"];
const skippable = (question: Question): Question => ({ ...question, optional: true });

const TEAM_SIZE = options(["so_eu", "Só eu"], ["2_5", "2 a 5"], ["6_15", "6 a 15"], ["mais_15", "Mais de 15"]);

export const SIGNUP_FLOWS: Record<"odontologia" | "imobiliaria" | "outro", SignupFlow> = {
  odontologia: {
    stepLabel: "Clínica",
    title: "Sua clínica",
    nameLabel: "Nome da clínica",
    namePlaceholder: "Ex: Clínica Aurora",
    company: [
      single("dentists", "Quantos dentistas?", options(["so_eu", "Só eu"], ["2_3", "2 a 3"], ["4_10", "4 a 10"], ["mais_10", "Mais de 10"])),
      single("attendants", "Quantas pessoas na recepção/atendimento?", options(["nenhuma", "Nenhuma"], ["1", "1"], ["2_3", "2 a 3"], ["4_mais", "4 ou mais"])),
    ],
    routine: [
      single("whatsappOwner", "Quem responde o WhatsApp hoje?", options(["recepcao", "Recepção"], ["dentista_dono", "Dentista/dono"], ["crc_comercial", "CRC/comercial"], ["quem_estiver_livre", "Quem estiver livre"])),
      skippable(single("agenda", "Onde fica a agenda?", options(["papel", "Papel"], ["planilha", "Planilha"], ["google_agenda", "Google Agenda"], ["software", "Software"]))),
      skippable(single("agendaSoftware", "Qual software?", options(["clinicorp", "Clinicorp"], ["simples_dental", "Simples Dental"], ["dental_office", "Dental Office"], other), { key: "agenda", value: "software" })),
      skippable(multi("patientSources", "De onde vêm os pacientes?", options(["instagram", "Instagram"], ["google", "Google"], ["indicacao", "Indicação"], ["anuncio", "Anúncio pago"], ["convenio", "Convênio"]))),
      skippable(single("serviceModel", "Como atendem?", options(["particular", "Só particular"], ["misto", "Particular e convênio"], ["convenio", "Mais convênio"]))),
      skippable(multi("treatments", "Principais tratamentos", options(["implante", "Implante"], ["ortodontia", "Ortodontia"], ["estetica", "Estética/lentes"], ["clinica_geral", "Clínico geral"], ["harmonizacao", "Harmonização"]))),
      multi("pains", "Maior dor hoje", options(["faltas", "Pacientes faltam"], ["lead_nao_agenda", "Lead não agenda"], ["some_apos_orcamento", "Paciente some depois do orçamento"], ["demora_resposta", "Demora pra responder"], ["origem_desconhecida", "Não sei de onde vêm os pacientes"]), 2),
    ],
  },
  imobiliaria: {
    stepLabel: "Imobiliária",
    title: "Sua imobiliária",
    nameLabel: "Nome da imobiliária",
    namePlaceholder: "Ex: Aurora Imóveis",
    company: [
      single("brokers", "Quantos corretores?", TEAM_SIZE),
      single("dealTypes", "Trabalha com", options(["venda", "Venda"], ["locacao", "Locação"], ["ambos", "Os dois"])),
    ],
    routine: [
      single("whatsappOwner", "Quem responde o WhatsApp hoje?", options(["corretor_proprio", "Cada corretor no próprio número"], ["central", "Número central/recepção"], ["dono", "Dono"])),
      single("leadStore", "Onde ficam os leads?", options(["whatsapp", "Só no WhatsApp"], ["planilha", "Planilha"], ["crm", "CRM"])),
      single("crm", "Qual CRM?", options(["kenlo", "Kenlo"], ["jetimob", "Jetimob"], ["imoview", "Imoview"], other), { key: "leadStore", value: "crm" }),
      multi("clientSources", "De onde vêm os clientes?", options(["portais", "Portais (ZAP, VivaReal, OLX)"], ["instagram", "Instagram"], ["indicacao", "Indicação"], ["anuncio", "Anúncio pago"], ["placa", "Placa"])),
      multi("propertyTypes", "Tipo de imóvel", options(["residencial", "Residencial"], ["comercial", "Comercial"], ["alto_padrao", "Alto padrão"], ["popular_mcmv", "Popular/MCMV"], ["rural", "Rural"])),
      multi("pains", "Maior dor hoje", options(["demora_atendimento", "Lead demora pra ser atendido"], ["lead_portal_ruim", "Lead de portal ruim"], ["corretor_sem_retorno", "Corretor não dá retorno"], ["falta_visita", "Cliente não aparece na visita"], ["perda_desconhecida", "Não sei quantos leads perco"]), 2),
    ],
  },
  outro: {
    stepLabel: "Empresa",
    title: "Sua empresa",
    nameLabel: "Nome da empresa",
    namePlaceholder: "Ex: Estúdio Aurora",
    company: [
      single("teamSize", "Tamanho da equipe", TEAM_SIZE),
      multi("pains", "Maior dor hoje", options(["demora_resposta", "Demora pra responder"], ["lead_nao_compra", "Lead não vira cliente"], ["some_apos_orcamento", "Cliente some depois do orçamento"], ["faltas", "Cliente falta ao horário marcado"], ["origem_desconhecida", "Não sei de onde vêm os clientes"]), 2),
    ],
    routine: [],
  },
};

export function flowOf(segment: string): SignupFlow | null {
  return Object.hasOwn(SIGNUP_FLOWS, segment) ? SIGNUP_FLOWS[segment as keyof typeof SIGNUP_FLOWS] : null;
}

export const selectedOf = (answers: Answers, key: string): string[] => {
  const value = answers[key];
  return Array.isArray(value) ? value : value ? [value] : [];
};

export const isVisible = (question: Question, answers: Answers) =>
  !question.when || selectedOf(answers, question.when.key).includes(question.when.value);

/** Campo de texto que acompanha a opção "Outro" de uma pergunta. */
export const otherKey = (key: string) => `${key}Other`;

/**
 * Confere as respostas das perguntas dadas e devolve só o que vale: chave
 * desconhecida ou pergunta escondida não são gravadas.
 */
export function checkAnswers(questions: readonly Question[], raw: Answers): { errors: Record<string, string>; answers: Answers } {
  const errors: Record<string, string> = {};
  const answers: Answers = {};
  for (const question of questions) {
    if (!isVisible(question, raw)) continue;
    const chosen = [...new Set(selectedOf(raw, question.key))].filter((value) => question.options.some((option) => option.value === value));
    if (!chosen.length) {
      if (!question.optional) errors[question.key] = "Escolha uma opção.";
    }
    else if (chosen.length > question.max) errors[question.key] = `Escolha no máximo ${question.max}.`;
    else answers[question.key] = question.max === 1 ? chosen[0]! : chosen;

    if (!chosen.includes(OTHER_VALUE)) continue;
    const detail = raw[otherKey(question.key)];
    const text = typeof detail === "string" ? detail.trim().slice(0, OTHER_DETAIL_MAX) : "";
    if (text) answers[otherKey(question.key)] = text;
    else errors[otherKey(question.key)] = "Conte qual é.";
  }
  return { errors, answers };
}

/** A resposta em texto; "Outro" mostra o que a pessoa escreveu. */
export function answerLabels(segment: string, answers: Answers, key: string): string | null {
  const flow = flowOf(segment);
  const question = flow && [...flow.company, ...flow.routine].find((item) => item.key === key);
  if (!question) return null;
  const detail = answers[otherKey(key)];
  return selectedOf(answers, key)
    .map((value) => (value === OTHER_VALUE && typeof detail === "string" ? detail : question.options.find((option) => option.value === value)?.label ?? value))
    .join(", ") || null;
}

/** Todas as respostas dadas, na ordem das telas. */
export function answerLines(segment: string, answers: Answers): [string, string][] {
  const flow = flowOf(segment);
  if (!flow) return [];
  return [...flow.company, ...flow.routine].flatMap((question) => {
    const text = answerLabels(segment, answers, question.key);
    return text ? [[question.label, text] as [string, string]] : [];
  });
}
