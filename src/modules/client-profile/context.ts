import { z } from "zod";
import { calendarDateLabel, optionalPastDate } from "@/lib/calendar-date";
import { formatBRL } from "@/lib/format";
import { ALL_INSIGHT_FIELDS, insightText } from "./insights";

/**
 * Parceiros, momento e identidade visual do cliente. Interno da Mavellium; fica
 * em `TenantProfile.context`, só com o preenchido. Importável por client component.
 */

export const MANAGEMENT_SYSTEMS = [
  { value: "clinicorp", label: "Clinicorp" },
  { value: "simples_dental", label: "Simples Dental" },
  { value: "outro", label: "Outro" },
  { value: "nenhum", label: "Nenhum" },
] as const;

export const ORIGINS = [
  { value: "indicacao", label: "Indicação" },
  { value: "prospeccao", label: "Prospecção" },
  { value: "evento", label: "Evento" },
  { value: "inbound", label: "Inbound" },
  { value: "outro", label: "Outro" },
] as const;

const BASE_LABELS = {
  marketingCompany: "Empresa de marketing",
  marketingContact: "Contato no marketing",
  trafficCompany: "Empresa de tráfego pago",
  trafficContact: "Contato no tráfego",
  adBudget: "Verba mensal de anúncios",
  managementSystem: "Sistema de gestão",
  managementSystemOther: "Qual sistema",
  startedOn: "Cliente da Mavellium desde",
  origin: "Como chegou",
  goals: "Objetivos",
  difficulties: "Dificuldades",
  results: "Resultados percebidos",
  brandColors: "Cores da marca",
  brandFonts: "Fontes",
  mediaFolder: "Pasta de arquivos (link)",
  brandNotes: "Observações da identidade",
} as const;
/** Parceiros e marca, mais os campos de `insights.ts`. */
export const CONTEXT_LABELS: Record<string, string> = { ...BASE_LABELS, ...Object.fromEntries(ALL_INSIGHT_FIELDS.map((field) => [field.key, field.label])) };
export type ContextField = string;
export type ClientContext = Partial<Record<ContextField, string>>;

export const PARTNER_FIELDS = ["marketingCompany", "marketingContact", "trafficCompany", "trafficContact", "adBudget", "managementSystem", "managementSystemOther", "startedOn", "origin", "goals", "difficulties", "results"] as const satisfies readonly ContextField[];
export const BRAND_FIELDS = ["brandColors", "brandFonts", "mediaFolder", "brandNotes"] as const satisfies readonly ContextField[];

const text = (max: number) => z.string().trim().max(max, `No máximo ${max} caracteres`);
const choice = (options: readonly { value: string }[]) =>
  z.string().refine((value) => value === "" || options.some((item) => item.value === value), "Opção inválida");

export const partnersSchema = z.object({
  marketingCompany: text(120),
  marketingContact: text(120),
  trafficCompany: text(120),
  trafficContact: text(120),
  /** Em centavos. */
  adBudget: z.string().regex(/^\d{0,10}$/, "Valor inválido").transform((value) => (Number(value) ? String(Number(value)) : "")),
  managementSystem: choice(MANAGEMENT_SYSTEMS),
  managementSystemOther: text(80),
  startedOn: optionalPastDate("Data inválida").transform((value) => value ?? ""),
  origin: choice(ORIGINS),
  goals: text(600),
  difficulties: text(1000),
  results: text(1000),
}).transform((value) => ({ ...value, managementSystemOther: value.managementSystem === "outro" ? value.managementSystemOther : "" }));

/** "#1a2b3c, 4D5E6F" → "#1A2B3C, #4D5E6F"; null se algo não for cor. */
export function parseColors(value: string): string | null {
  const colors = value.split(/[\s,;]+/).filter(Boolean).map((item) => `#${item.replace(/^#/, "").toUpperCase()}`);
  return colors.length <= 12 && colors.every((item) => /^#[0-9A-F]{6}$/.test(item)) ? colors.join(", ") : null;
}

export const brandSchema = z.object({
  brandColors: text(200).refine((value) => parseColors(value) !== null, "Cores no formato #1A2B3C, separadas por vírgula").transform((value) => parseColors(value) ?? ""),
  brandFonts: text(160),
  // Só https: o valor vira link na tela.
  mediaFolder: text(500).refine((value) => value === "" || /^https:\/\/\S+$/i.test(value), "Cole um link que comece com https://"),
  brandNotes: text(600),
});

export type PartnersInput = z.input<typeof partnersSchema>;
export type BrandInput = z.input<typeof brandSchema>;

export function parseContext(stored: unknown): ClientContext {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return {};
  return Object.fromEntries(Object.keys(CONTEXT_LABELS).flatMap((field) => {
    const value = (stored as Record<string, unknown>)[field];
    return typeof value === "string" && value ? [[field, value]] : [];
  }));
}

export function contextText(field: ContextField, value: string | undefined): string | null {
  if (!value) return null;
  const insight = ALL_INSIGHT_FIELDS.find((item) => item.key === field);
  if (insight) return insightText(insight, value);
  if (field === "adBudget") return formatBRL(Number(value));
  if (field === "startedOn") return calendarDateLabel(value);
  if (field === "managementSystem") return MANAGEMENT_SYSTEMS.find((item) => item.value === value)?.label ?? value;
  if (field === "origin") return ORIGINS.find((item) => item.value === value)?.label ?? value;
  return value;
}
