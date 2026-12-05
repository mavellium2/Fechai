import { z } from "zod";
import { BRAZILIAN_STATES, isValidCep, isValidCnpj, onlyDigits } from "@/lib/br-lead";
import { calendarDateLabel, optionalPastDate } from "@/lib/calendar-date";
import { formatBRL } from "@/lib/format";
import { INSIGHT_KEYS } from "./insights";
import { NICHES, nicheOf, type NicheKey } from "./niches";

/** Seções, campos e validação do perfil. Importável por client component. */

/** Campos de endereço da Identificação. Moram no `Tenant`, não no perfil. */
export const ADDRESS_FIELDS = ["zipCode", "street", "addressNumber", "complement", "neighborhood", "city", "state"] as const;

export const SECTIONS = ["identification", "business", "team", "partners", "media", ...INSIGHT_KEYS] as const;
export type ProfileSection = (typeof SECTIONS)[number];

export const SERVICE_MODELS = [
  { value: "particular", label: "Particular" },
  { value: "convenio", label: "Convênio" },
  { value: "misto", label: "Misto" },
] as const;

export const WEEKDAYS = [
  { value: "mon", label: "Segunda" },
  { value: "tue", label: "Terça" },
  { value: "wed", label: "Quarta" },
  { value: "thu", label: "Quinta" },
  { value: "fri", label: "Sexta" },
  { value: "sat", label: "Sábado" },
  { value: "sun", label: "Domingo" },
] as const;
export type Weekday = (typeof WEEKDAYS)[number]["value"];
export type DayHours = { closed: boolean; open: string | null; close: string | null };
export type OpeningHours = Partial<Record<Weekday, DayHours>>;

export const FIELD_LABELS: Record<string, string> = {
  tradeName: "Nome fantasia",
  legalName: "Razão social",
  cnpj: "CNPJ",
  foundedOn: "Data de abertura",
  cnaes: "CNAEs",
  companyData: "Dados na Receita",
  zipCode: "CEP",
  street: "Logradouro",
  addressNumber: "Número",
  complement: "Complemento",
  neighborhood: "Bairro",
  city: "Cidade",
  state: "UF",
  niche: "Nicho",
  nicheOther: "Qual nicho",
  specialties: "Especialidades",
  serviceModel: "Modelo de atendimento",
  unitCount: "Unidades",
  professionalCount: "Profissionais",
  attendantCount: "Pessoas no atendimento",
  openingHours: "Horário de funcionamento",
};

const text = (max: number) => z.string().trim().max(max).transform((value) => value || null);
const required = (message: string, max = 120) => z.string().trim().min(1, message).max(max);

/** O primeiro é o principal. */
export type Cnae = { code: string; description: string };
export type CompanyData = { size: string; legalNature: string; /** Em centavos. */ shareCapital: number | null; simples: boolean | null };

/** "8630504" → "8630-5/04". */
export function maskCnae(value: string): string {
  return onlyDigits(value).slice(0, 7).replace(/^(\d{4})(\d)/, "$1-$2").replace(/-(\d)(\d)/, "-$1/$2");
}

export function companyDataLines(data: CompanyData): [string, string][] {
  return ([
    ["Porte", data.size],
    ["Natureza jurídica", data.legalNature],
    ["Capital social", data.shareCapital === null ? "" : formatBRL(data.shareCapital)],
    ["Simples Nacional", data.simples === null ? "" : data.simples ? "Optante" : "Não optante"],
  ] as [string, string][]).filter(([, value]) => value);
}

const cnaes = z.array(z.object({ code: z.string().regex(/^\d{7}$/, "CNAE inválido: são 7 dígitos"), description: z.string().trim().max(200) }))
  .max(100)
  .transform((list) => {
    const unique = list.filter((item, index) => list.findIndex((other) => other.code === item.code) === index);
    return unique.length ? unique : null;
  });
const companyData = z.object({
  size: z.string().trim().max(80),
  legalNature: z.string().trim().max(160),
  shareCapital: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable(),
  simples: z.boolean().nullable(),
}).nullable();

export const identificationSchema = z.object({
  cnaes: cnaes.default([]),
  companyData: companyData.default(null),
  tradeName: required("Informe o nome fantasia"),
  legalName: text(160),
  cnpj: z.string().trim()
    .refine((value) => value === "" || isValidCnpj(value), "CNPJ inválido")
    .transform((value) => onlyDigits(value) || null),
  foundedOn: optionalPastDate("Data de abertura inválida"),
  zipCode: z.string().trim()
    .refine((value) => value === "" || isValidCep(value), "CEP inválido: são 8 dígitos")
    .transform((value) => onlyDigits(value) || null),
  street: text(160),
  addressNumber: text(20),
  complement: text(120),
  neighborhood: text(120),
  city: required("Informe a cidade", 80),
  state: z.enum(BRAZILIAN_STATES, { message: "Escolha a UF" }),
});

const count = z.string().trim()
  .refine((value) => value === "" || (/^\d{1,5}$/.test(value)), "Use um número inteiro")
  .transform((value) => (value === "" ? null : Number(value)));

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable();
const day = z.object({ closed: z.boolean(), open: time, close: time });

export const businessSchema = z.object({
  niche: z.enum(Object.keys(NICHES) as [NicheKey, ...NicheKey[]], { message: "Escolha o nicho" }),
  nicheOther: text(80),
  specialties: z.array(z.string()).max(50),
  serviceModel: z.union([z.literal(""), z.enum(["particular", "convenio", "misto"])]).transform((value) => value || null),
  unitCount: count,
  professionalCount: count,
  attendantCount: count,
  openingHours: z.record(z.string(), day),
}).superRefine((value, ctx) => {
  for (const { value: key, label } of WEEKDAYS) {
    const hours = value.openingHours[key];
    if (!hours || hours.closed) continue;
    if (!hours.open || !hours.close || hours.open >= hours.close) {
      ctx.addIssue({ code: "custom", path: ["openingHours"], message: `${label}: informe abertura antes do fechamento` });
    }
  }
}).transform((value) => {
  // Campo que o nicho não usa não fica guardado.
  const niche = nicheOf(value.niche)!;
  const openingHours: OpeningHours = {};
  for (const { value: key } of WEEKDAYS) {
    const hours = value.openingHours[key];
    if (hours) openingHours[key] = hours.closed ? { closed: true, open: null, close: null } : hours;
  }
  return {
    ...value,
    nicheOther: value.niche === "outro" ? value.nicheOther : null,
    specialties: niche.specialties.map((item) => item.value).filter((item) => value.specialties.includes(item)),
    serviceModel: niche.usesServiceModel ? value.serviceModel : null,
    openingHours: Object.keys(openingHours).length ? openingHours : null,
  };
});

export type IdentificationInput = z.input<typeof identificationSchema>;
export type BusinessInput = z.input<typeof businessSchema>;

/** Texto estável: o jsonb do Postgres devolve as chaves em outra ordem. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value).sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([key, item]) => `${key}:${stable(item)}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

const empty = (value: unknown) => value === undefined || value === "" || (Array.isArray(value) && !value.length) ? null : value;

/** Só os campos que realmente mudaram. */
export function diffFields(before: Record<string, unknown>, after: Record<string, unknown>) {
  return Object.keys(after)
    .map((field) => ({ field, oldValue: empty(before[field]) ?? null, newValue: empty(after[field]) ?? null }))
    .filter((change) => stable(change.oldValue) !== stable(change.newValue));
}

/** Valor do histórico em texto para a tela. */
export function describeValue(field: string, value: unknown, niche?: string | null): string {
  if (value === null || value === undefined) return "vazio";
  if (field === "cnaes") return (value as Cnae[]).map((item) => [maskCnae(item.code), item.description].filter(Boolean).join(" ")).join("; ");
  if (field === "companyData") return companyDataLines(value as CompanyData).map(([label, text]) => `${label}: ${text}`).join("; ") || "vazio";
  if (field === "foundedOn") return calendarDateLabel(String(value));
  if (field === "niche") return nicheOf(String(value))?.label ?? String(value);
  if (field === "serviceModel") return SERVICE_MODELS.find((item) => item.value === value)?.label ?? String(value);
  if (field === "specialties" && Array.isArray(value)) {
    const all = [...(nicheOf(niche)?.specialties ?? []), ...Object.values(NICHES).flatMap((config) => [...config.specialties])];
    return value.map((item) => all.find((option) => option.value === item)?.label ?? String(item)).join(", ");
  }
  if (field === "openingHours") {
    const hours = value as OpeningHours;
    return WEEKDAYS.flatMap(({ value: key, label }) => {
      const day = hours[key];
      return day ? [`${label} ${day.closed ? "fechado" : `${day.open}–${day.close}`}`] : [];
    }).join(", ");
  }
  return String(value);
}
