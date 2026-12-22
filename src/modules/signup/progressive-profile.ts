import { z } from "zod";
import { NICHES } from "@/modules/client-profile/niches";
import { formatBRLWhole } from "@/lib/format";
import { SIGNUP_FLOWS } from "./questions";

export const jobs = {
  dono: "Dono(a)", dentista: "Dentista", dono_dentista: "Dono(a) e dentista",
  recepcao: "Recepção", gerente: "Gestor(a)", comercial_crc: "Comercial / CRC", outro: "Outra função",
};
export const experience = ["Menos de 1 ano", "1 a 3 anos", "4 a 6 anos", "7 a 10 anos", "Mais de 10 anos"] as const;
export const ages = ["Até 24 anos", "25 a 34 anos", "35 a 44 anos", "45 a 54 anos", "55 anos ou mais"] as const;
export const personalSchema = z.object({
  job: z.enum(jobsKeys()),
  tenure: z.enum(experience),
  age: z.enum(ages).optional(),
});
function jobsKeys() {
  return Object.keys(jobs) as [keyof typeof jobs, ...(keyof typeof jobs)[]];
}

/**
 * A função que o /cadastro já respondeu, na lista desta pergunta. "Dono(a) /
 * Dentista" do cadastro é quem abriu a conta como dono (a função no catálogo
 * já vira "Dono"), então não se pergunta de novo.
 */
export function signupJob(jobFunction: string | null | undefined): keyof typeof jobs | null {
  if (!jobFunction) return null;
  if (jobFunction === "dono_dentista") return "dono";
  return Object.hasOwn(jobs, jobFunction) ? (jobFunction as keyof typeof jobs) : null;
}

type Question = { key: string; label: string; options: readonly { value: string; label: string }[]; multiple?: boolean };
const choices = (labels: string[]) => labels.map(label => ({ value: label, label }));
const money = formatBRLWhole;
const { company, routine } = SIGNUP_FLOWS.odontologia;
export const clinicQuestions: Question[] = [
  { key: "ticket", label: "Qual é o ticket médio por paciente?", options: choices([
    `Até ${money(50000)}`, `Acima de ${money(50000)} até ${money(150000)}`,
    `Acima de ${money(150000)} até ${money(300000)}`, `Acima de ${money(300000)}`,
  ]) },
  { key: "sales", label: "Quem acompanha os orçamentos até o fechamento?", options: choices([
    "Dono ou dentista", "Recepção", "Equipe comercial", "Equipe terceirizada", "Não há responsável fixo",
  ]) },
  { key: "budgetFollowUp", label: "Como vocês acompanham orçamentos em aberto?", options: choices([
    "Temos uma rotina de retornos", "Entramos em contato às vezes", "Esperamos o paciente procurar a clínica",
  ]) },
  { key: "specialties", label: "Quais são as especialidades da clínica?", multiple: true,
    options: [...NICHES.odontologia.specialties, { value: "outras", label: "Outras" }] },
  ...[...company, ...routine].filter(q => ["dentists", "attendants", "whatsappOwner", "patientSources", "agenda"].includes(q.key))
    .map(q => ({ key: q.key, label: q.label, options: q.options, multiple: q.max > 1 })),
  { key: "agendaSoftware", label: "Qual sistema de gestão vocês usam?", options: routine.find(q => q.key === "agendaSoftware")!.options },
];

const record = (raw: unknown): Record<string, unknown> =>
  raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
export const surveySchema = z.object({
  answers: z.record(z.string(), z.array(z.string())).default({}),
  nextAt: z.number().optional(),
});
export function readSurvey(raw: unknown) {
  return surveySchema.safeParse(raw).data ?? { answers: {}, nextAt: undefined };
}
export const tomorrow = (now: number) => now + 86400000;
export function needsPersonal(raw: unknown, now: number) {
  const nextAt = record(raw).nextAt;
  return !personalSchema.safeParse(raw).success && !(typeof nextAt === "number" && nextAt > now);
}

type Clinic = {
  businessSegment: string | null; signupAnswers: unknown; clinicSurvey: unknown;
  profile: { niche: string | null; context: unknown; professionalCount: number | null;
    attendantCount: number | null; specialties: string[] } | null;
};
export function nextClinicQuestion(tenant: Clinic, now: number) {
  const profile = tenant.profile;
  if ((profile?.niche ?? tenant.businessSegment) !== "odontologia") return null;
  const { answers, nextAt } = readSurvey(tenant.clinicSurvey);
  if (nextAt && nextAt > now) return null;
  const signup = record(tenant.signupAnswers);
  const context = record(profile?.context);
  const known: Record<string, unknown> = {
    ticket: context.ticket, sales: context.followUpOwner, budgetFollowUp: context.budgetFollowUp,
    specialties: profile?.specialties.length || (Array.isArray(signup.treatments) ? signup.treatments.length : signup.treatments),
    dentists: profile?.professionalCount != null, attendants: profile?.attendantCount != null,
    whatsappOwner: context.attendants, agenda: context.managementSystem, agendaSoftware: context.managementSystem,
  };
  return clinicQuestions.find(q => {
    if (q.key === "agendaSoftware" && (signup.agenda ?? answers.agenda?.[0]) !== "software") return false;
    const value = signup[q.key];
    return !answers[q.key]?.length && !known[q.key] && !(Array.isArray(value) ? value.length : value);
  }) ?? null;
}
export function validChoices(q: Question, values: string[]) {
  return values.length > 0 && (q.multiple || values.length === 1) && new Set(values).size === values.length &&
    values.every(value => q.options.some(option => option.value === value));
}
export function clinicLines(raw: unknown) {
  const { answers } = readSurvey(raw);
  return clinicQuestions.flatMap(q => {
    const labels = q.options.filter(o => answers[q.key]?.includes(o.value)).map(o => o.label);
    return labels.length ? [[q.label, labels.join(", ")]] : [];
  });
}
