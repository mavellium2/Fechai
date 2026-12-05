import { z } from "zod";
import { calendarDateLabel, optionalPastDate } from "@/lib/calendar-date";
import { WEEKDAYS, type Weekday } from "./fields";

/**
 * O que a Mavellium sabe para lidar com cada pessoa. Interno: nunca vai para
 * tela ou API do cliente. Fica em `ClientPerson.relationship`, só com o que foi
 * preenchido. Importável por client component.
 */

export const CHANNELS = [
  { value: "whatsapp", label: "WhatsApp" },
  { value: "ligacao", label: "Ligação" },
  { value: "email", label: "E-mail" },
  { value: "presencial", label: "Presencial" },
] as const;

export const STYLES = [
  { value: "direto", label: "Direto" },
  { value: "detalhista", label: "Detalhista" },
  { value: "relacional", label: "Relacional" },
] as const;

export const SENTIMENTS = [
  { value: "entusiasta", label: "Entusiasta" },
  { value: "neutro", label: "Neutro" },
  { value: "resistente", label: "Resistente" },
] as const;

export const TRAINING = [
  { value: "treinado", label: "Já recebeu treinamento" },
  { value: "pendente", label: "Falta treinar" },
] as const;

export const USAGE = [
  { value: "frequente", label: "Usa no dia a dia" },
  { value: "pouco", label: "Usa pouco" },
  { value: "nao_usa", label: "Não usa" },
] as const;

export const RELATIONSHIP_LABELS = {
  channel: "Canal preferido",
  bestTime: "Melhor horário",
  style: "Perfil de conversa",
  sentiment: "Relação com a Mavellium",
  values: "O que mais valoriza",
  decides: "Com quem decide e como",
  notes: "Observações",
  joinedOn: "Na clínica desde",
  clinicDays: "Dias na clínica",
  specialty: "Especialidade",
  training: "Treinamento no Fechai",
  usage: "Uso do Fechai",
  instagram: "Instagram",
  linkedin: "LinkedIn",
  interests: "Interesses",
  lastContactOn: "Último contato",
  lastContactSubject: "Assunto do último contato",
} as const;
export type RelationshipField = keyof typeof RELATIONSHIP_LABELS;
export const RELATIONSHIP_FIELDS = Object.keys(RELATIONSHIP_LABELS) as RelationshipField[];

const OPTIONS: Partial<Record<RelationshipField, readonly { value: string; label: string }[]>> = {
  channel: CHANNELS, style: STYLES, sentiment: SENTIMENTS, training: TRAINING, usage: USAGE,
};

const choice = (options: readonly { value: string }[]) =>
  z.string().refine((value) => value === "" || options.some((item) => item.value === value), "Opção inválida").transform((value) => value || null);
const text = (max: number) => z.string().trim().max(max, `No máximo ${max} caracteres`).transform((value) => value || null);

/** "@ana", "instagram.com/ana/" ou a URL inteira viram "ana". */
export const socialHandle = (value: string) => value.trim()
  .replace(/^(https?:\/\/)?([a-z]{2,3}\.)?(instagram\.com|linkedin\.com\/in)\//i, "")
  .replace(/[?#].*$/, "")
  .replace(/^@|\/+$/g, "");

/** Só o usuário é guardado: o link é montado aqui, nunca aceito pronto. */
const handle = z.string().max(200).transform(socialHandle)
  .refine((value) => value === "" || /^[\p{L}\p{N}._%-]{1,100}$/u.test(value), "Informe só o usuário ou o link do perfil")
  .transform((value) => value || null);

const weekday = z.enum(WEEKDAYS.map((day) => day.value) as [Weekday, ...Weekday[]]);

export const relationshipSchema = z.object({
  channel: choice(CHANNELS),
  bestTime: text(80),
  style: choice(STYLES),
  sentiment: choice(SENTIMENTS),
  values: text(300),
  decides: text(300),
  notes: text(1000),
  joinedOn: optionalPastDate("Data de entrada na clínica inválida"),
  clinicDays: z.array(weekday).transform((days) => {
    const chosen = WEEKDAYS.map((day) => day.value).filter((day) => days.includes(day));
    return chosen.length ? chosen : null;
  }),
  specialty: text(80),
  training: choice(TRAINING),
  usage: choice(USAGE),
  instagram: handle,
  linkedin: handle,
  interests: text(300),
  lastContactOn: optionalPastDate("Data do último contato inválida"),
  lastContactSubject: text(200),
});
export type RelationshipInput = z.input<typeof relationshipSchema>;
export type RelationshipData = z.output<typeof relationshipSchema>;

export type Relationship = Partial<Omit<Record<RelationshipField, string>, "clinicDays"> & { clinicDays: Weekday[] }>;

/** O JSON gravado, só com os campos conhecidos e preenchidos. */
export function parseRelationship(stored: unknown): Relationship {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return {};
  return Object.fromEntries(RELATIONSHIP_FIELDS.flatMap((field) => {
    const value = (stored as Record<string, unknown>)[field];
    const valid = field === "clinicDays" ? Array.isArray(value) && value.length > 0 : typeof value === "string" && value !== "";
    return valid ? [[field, value]] : [];
  })) as Relationship;
}

/** Valor de um campo em texto, para a tela e o histórico; null se vazio. */
export function relationshipText(field: RelationshipField, value: unknown): string | null {
  if (!value) return null;
  if (field === "clinicDays") return WEEKDAYS.filter((day) => (value as string[]).includes(day.value)).map((day) => day.label).join(", ") || null;
  if (field === "joinedOn" || field === "lastContactOn") return calendarDateLabel(String(value));
  return OPTIONS[field]?.find((item) => item.value === value)?.label ?? String(value);
}
