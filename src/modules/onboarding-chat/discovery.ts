/**
 * A descoberta da necessidade é roteiro fixo: perguntas e recomendação saem do
 * sistema, e clique em botão grava direto, sem IA. A IA só entra quando o
 * cliente escreve com as próprias palavras.
 */
import { agentCountLabel, agentPlan } from "@/modules/agent-profile/agent-plan";
import { audienceOf, fieldByKey, placeOf, formatFieldValue, missingFields, type FieldDef, type FieldKey, type Niche, type ProfileView } from "@/modules/agent-profile/fields";
import { selectedOf, type Answers } from "@/modules/signup/questions";
import { CONNECT_OPTIONS, CONNECT_QUESTION, SKIP_CONNECT, type ChatOptions } from "./tools";

export const WELCOME_CHOICES = { solve: "Resolver essa dor", more: "Isso e mais coisas", other: "É para outra coisa" } as const;

/** Dor marcada no cadastro → tarefa do agente. Os valores das dores são os do /cadastro, de todos os nichos. */
const TASK_OF_PAIN: Record<string, string> = {
  faltas: "confirmar_consulta",
  lead_nao_agenda: "agendar",
  some_apos_orcamento: "recuperar_orcamento",
  demora_resposta: "tirar_duvidas",
  origem_desconhecida: "qualificar",
  demora_atendimento: "tirar_duvidas",
  lead_portal_ruim: "qualificar",
  corretor_sem_retorno: "recuperar_orcamento",
  falta_visita: "confirmar_consulta",
  perda_desconhecida: "qualificar",
  lead_nao_compra: "qualificar",
};

export type Say = { content: string; options: ChatOptions | null };
export type Quick = { save: { field: FieldKey; value: unknown } } | { say: Say } | null;

export const buttons = (key: FieldKey, multiple: boolean, niche: Niche): ChatOptions => ({ field: key, multiple, items: fieldByKey(key, niche)!.options!.map((o) => o.label) });

const CONFIRM_MANY = { yes: "É só isso", change: "Tem outros" };
const CONFIRM_ONE = { yes: "Sim, é isso", change: "Mudou" };

const isMany = (field: FieldDef) => field.kind === "multi" || field.kind === "list" || field.kind === "services";

/** Clínica que não disse onde fica a agenda, ou disse Clinicorp, recebe a oferta de conexão. */
export const usesClinicorp = (answers: Answers, niche: Niche) =>
  niche === "odontologia" && (selectedOf(answers, "agendaSoftware")[0] === "clinicorp" || !selectedOf(answers, "agenda").length);

/** `true` = Clinicorp, `"fonte"` = site ou arquivo enviado, `false` = o resto. */
export type Found = boolean | "fonte";

export const foundIn = (profile: ProfileView, key: string): Found =>
  profile.fromSource?.includes(key) ? "fonte" : Boolean(profile.imported?.includes(key));

/** Só estes o /cadastro preenche (`session.ts`). */
const SIGNUP_FIELDS: FieldKey[] = ["attendance", "treatments", "operation", "propertyTypes", "businessType"];

/** Pergunta se o que já temos continua valendo, em vez de perguntar do zero. */
export function askConfirm(field: FieldDef, value: unknown, found: Found = false): Say {
  const many = isMany(field);
  const choices = many ? CONFIRM_MANY : CONFIRM_ONE;
  const shown = formatFieldValue(field, value);
  const source =
    found === "fonte"
      ? `No material que você enviou encontrei em “${field.label}”: ${shown}`
      : found
        ? `No Clinicorp encontrei em “${field.label}”: ${shown}${field.key === "businessHours" ? " (deduzi pelas consultas dos últimos 60 dias)" : ""}`
        : SIGNUP_FIELDS.includes(field.key)
          ? `No cadastro você marcou em “${field.label}”: ${shown}`
          : `Tenho anotado em “${field.label}”: ${shown}`;
  return {
    content: `${source}. ${many ? "É só isso mesmo, ou tem outros?" : "Continua assim?"}`,
    options: { field: field.key, confirm: true, multiple: false, items: [choices.yes, choices.change] },
  };
}

/** A próxima pergunta da ficha, na ordem do roteiro. */
export function nextQuestion(profile: ProfileView): Say {
  const next = missingFields(profile.values, profile.unconfirmed, profile.niche)[0];
  if (!next) return { content: "Sua ficha está completa! Quer ajustar alguma coisa?", options: null };
  if (profile.unconfirmed.includes(next.key)) return askConfirm(next, profile.values[next.key], foundIn(profile, next.key));
  return { content: next.question, options: next.options ? buttons(next.key, next.kind === "multi", profile.niche) : null };
}

/**
 * A pergunta da necessidade (o que o agente vai fazer). Na clínica e na
 * imobiliária abre a conversa; em "outro" vem logo depois de saber o que a
 * empresa faz.
 */
export function needQuestion(pain: string | undefined): Say {
  return pain
    ? {
        content: `No cadastro você disse que a maior dor é “${pain.toLowerCase()}”. O agente é para resolver isso, tem mais coisa para ele fazer, ou é para outra coisa?`,
        options: { multiple: false, items: Object.values(WELCOME_CHOICES) },
      }
    : { content: "E o que você quer que o agente faça?", options: null };
}

/** Respostas à conferência do cadastro, sem IA. */
function quickConfirm(text: string, last: ChatOptions, profile: ProfileView): Quick {
  const field = fieldByKey(last.field!, profile.niche);
  if (!field) return null;
  const value = profile.values[field.key];
  const choices = isMany(field) ? CONFIRM_MANY : CONFIRM_ONE;
  if (text === choices.yes) return { save: { field: field.key, value } };
  if (text === choices.change) {
    // Sem opções fechadas (endereço, horário, lista): a correção vem escrita.
    if (!field.options) return { say: { content: "Me conta o que está diferente ou o que falta.", options: null } };
    const current = field.kind === "multi" ? (value as string[]) : [];
    return {
      say: {
        content: field.kind === "multi" ? "Marque todos os que valem. Se faltar algum na lista, é só escrever." : field.question,
        options: {
          ...buttons(field.key, field.kind === "multi", profile.niche),
          confirm: true,
          selected: field.options!.filter((o) => current.includes(o.value)).map((o) => o.label),
        },
      },
    };
  }
  return null;
}

/** O que dá para resolver sem IA: os botões de abertura e as respostas por clique. */
export function quickAnswer(text: string, last: ChatOptions | null, answers: Answers, profile: ProfileView): Quick {
  if (last?.connect && text === SKIP_CONNECT) return { say: nextQuestion(profile) };
  if (last?.confirm && last.field) {
    const confirmed = quickConfirm(text, last, profile);
    if (confirmed) return confirmed;
  }
  if (text === WELCOME_CHOICES.solve) {
    const tasks = selectedOf(answers, "pains").flatMap((pain) => TASK_OF_PAIN[pain] ?? []);
    return tasks.length ? { save: { field: "tasks", value: tasks } } : null;
  }
  if (text === WELCOME_CHOICES.more) {
    return { say: { content: "Marque tudo o que o agente deve fazer, incluindo o que resolve essa dor. Se faltar algo na lista, é só escrever.", options: buttons("tasks", true, profile.niche) } };
  }
  if (text === WELCOME_CHOICES.other) {
    return { say: { content: "Me conta com as suas palavras: o que o agente vai fazer?", options: null } };
  }

  if (!last?.field) return null;
  const field = fieldByKey(last.field, profile.niche);
  if (!field?.options) return null;
  // Os rótulos têm vírgula ("Outro público, que não são pacientes"): casa um a
  // um e só aceita se não sobrar texto.
  let rest = text;
  const value: string[] = [];
  for (const option of field.options) {
    if (!rest.includes(option.label)) continue;
    rest = rest.replace(option.label, "");
    value.push(option.value);
  }
  if (!value.length || rest.replace(/[,\s]/g, "")) return null;
  return { save: { field: last.field, value: field.kind === "choice" ? value[0] : value } };
}

export function askSeparations(profile: ProfileView): Say {
  const field = fieldByKey("tasks", profile.niche)!;
  return {
    content: `Anotei o que o agente vai fazer: ${formatFieldValue(field, profile.values.tasks)}. Se faltar alguma tarefa, é só dizer.\n\nAlgum atendimento precisa ficar separado do principal?`,
    options: buttons("separations", false, profile.niche),
  };
}

export function outOfScriptMessage(description: string, niche: Niche): Say {
  const who = audienceOf(niche);
  return {
    content: `Entendi: ${description}. Isso não é atendimento de ${who}, e o roteiro que tenho hoje é só para isso, então não vou te fazer perguntas que não fazem sentido. Para montar esse agente, fale com a equipe da Mavellium.\n\nVocê também quer um agente para atender os ${who} ${placeOf(niche)}?`,
    options: null,
  };
}

/** A recomendação e, em seguida, a primeira pergunta da ficha. */
export function planMessage(profile: ProfileView, limit: number, offerClinicorp = false): Say | null {
  const plan = agentPlan(profile.values, limit);
  if (!plan) return null;
  const next = offerClinicorp ? { content: CONNECT_QUESTION, options: CONNECT_OPTIONS } : nextQuestion(profile);
  const parts = [
    plan.agents.length === 1
      ? `Pelo que você contou, 1 agente resolve. ${plan.agents[0]!.reason}`
      : `Pelo que você contou, você precisa de ${agentCountLabel(plan)}:\n${plan.agents.map((a) => `• ${a.name}: ${a.reason}`).join("\n")}`,
    plan.overLimit ? `Seu plano atual permite ${limit}, então começamos pelo principal.` : plan.agents.length > 1 ? "Começamos pelo principal e os outros você configura depois." : "",
    next.content,
  ];
  return { content: parts.filter(Boolean).join("\n\n"), options: next.options };
}
