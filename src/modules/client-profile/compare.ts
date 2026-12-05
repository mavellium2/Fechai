import { formatBRL } from "@/lib/format";
import { SERVICE_MODELS } from "./fields";
import { parseContext, ORIGINS } from "./context";
import { ALL_INSIGHT_FIELDS, type Option } from "./insights";
import { NICHE_OPTIONS, nicheOf } from "./niches";
import { SERVICES } from "./suppliers";

/**
 * Comparação entre clientes, para desenhar o ICP: o que cada um é (`factsOf`) e
 * quantos compartilham cada resposta (`distribution`). Puro.
 */

export type Attribute = { key: string; label: string; group: string; options?: readonly Option[] };

type Band = [limit: number, value: string, label: string];
const COUNT_BANDS: Band[] = [[1, "1", "1"], [3, "2_3", "2 a 3"], [6, "4_6", "4 a 6"], [12, "7_12", "7 a 12"], [Infinity, "13", "13 ou mais"]];
const TICKET_BANDS: Band[] = [[30_000, "ate_300", `Até ${formatBRL(30_000)}`], [100_000, "ate_1000", "R$ 300 a 1.000"], [300_000, "ate_3000", "R$ 1.000 a 3.000"], [Infinity, "mais", `Mais de ${formatBRL(300_000)}`]];
const AD_BANDS: Band[] = [[100_000, "ate_1000", "Até R$ 1 mil"], [300_000, "ate_3000", "R$ 1 a 3 mil"], [1_000_000, "ate_10000", "R$ 3 a 10 mil"], [Infinity, "mais", "Mais de R$ 10 mil"]];
const bandOptions = (bands: Band[]) => bands.map(([, value, label]) => ({ value, label }));
const band = (bands: Band[], value: number | null) => (value === null ? [] : [bands.find(([limit]) => value <= limit)![1]]);

const insight = (group: string, ...keys: string[]): Attribute[] => keys.map((key) => {
  const field = ALL_INSIGHT_FIELDS.find((item) => item.key === key)!;
  return { key, label: field.label, group, options: field.options };
});

export const ATTRIBUTES: Attribute[] = [
  ...insight("Por que compram", "buyReasons", "buyBlockers"),
  { key: "origin", label: "Como chegou", group: "Por que compram", options: ORIGINS },
  { key: "niche", label: "Nicho", group: "Quem são", options: NICHE_OPTIONS },
  { key: "specialties", label: "Especialidades", group: "Quem são" },
  { key: "serviceModel", label: "Modelo de atendimento", group: "Quem são", options: SERVICE_MODELS },
  { key: "state", label: "UF", group: "Quem são" },
  { key: "city", label: "Cidade", group: "Quem são" },
  { key: "unitCount", label: "Unidades", group: "Porte", options: bandOptions(COUNT_BANDS) },
  { key: "professionalCount", label: "Profissionais", group: "Porte", options: bandOptions(COUNT_BANDS) },
  { key: "attendantCount", label: "Pessoas no atendimento", group: "Porte", options: bandOptions(COUNT_BANDS) },
  ...insight("Porte", "revenueRange"),
  { key: "ticket", label: "Ticket médio", group: "Porte", options: bandOptions(TICKET_BANDS) },
  { key: "adBudget", label: "Verba mensal de anúncios", group: "Porte", options: bandOptions(AD_BANDS) },
  ...insight("Como atendem", "channels", "responseTime", "confirmation", "budgetFollowUp", "noShowRecovery", "relationshipControl", "newClientsMonth"),
  ...SERVICES.map((service) => ({ key: service.value, label: service.label, group: "Quem atende eles" })),
];

export type ProfileFacts = {
  state: string | null; city: string | null;
  profile: { niche?: string | null; specialties?: unknown; serviceModel?: string | null; unitCount?: number | null; professionalCount?: number | null; attendantCount?: number | null; context?: unknown } | null;
  suppliers: { service: string; endedOn: string | null; company: { name: string } | null }[];
};
/** Respostas por atributo; lista vazia = não informado. */
export type Facts = Record<string, string[]>;

export function factsOf(input: ProfileFacts): Facts {
  const profile = input.profile ?? {};
  const context = parseContext(profile.context);
  const one = (value: string | null | undefined) => (value ? [value] : []);
  const many = (value: string | undefined) => value?.split(",") ?? [];
  const niche = nicheOf(profile.niche);
  const specialties = Array.isArray(profile.specialties) ? profile.specialties as string[] : [];
  const number = (value: string | undefined) => (value ? Number(value) : null);
  return {
    ...Object.fromEntries(ALL_INSIGHT_FIELDS.filter((field) => field.kind === "choice" || field.kind === "multi").map((field) => [field.key, many(context[field.key])])),
    origin: one(context.origin),
    niche: one(profile.niche),
    specialties: specialties.map((value) => niche?.specialties.find((item) => item.value === value)?.label ?? value),
    serviceModel: one(profile.serviceModel),
    state: one(input.state), city: one(input.city && input.state ? `${input.city}/${input.state}` : input.city),
    unitCount: band(COUNT_BANDS, profile.unitCount ?? null),
    professionalCount: band(COUNT_BANDS, profile.professionalCount ?? null),
    attendantCount: band(COUNT_BANDS, profile.attendantCount ?? null),
    ticket: band(TICKET_BANDS, number(context.ticket)),
    adBudget: band(AD_BANDS, number(context.adBudget)),
    // Marketing, tráfego e sistema: o de agora. Atendimento/CRM: tudo que já usaram.
    ...Object.fromEntries(SERVICES.map((service) => [service.value, [...new Set(input.suppliers
      .filter((row) => row.service === service.value && (service.value === "atendimento" || !row.endedOn))
      .map((row) => row.company?.name ?? "Nenhum"))]])),
  };
}

export function labelOf(attribute: Attribute, value: string) {
  return attribute.options?.find((item) => item.value === value)?.label ?? value;
}

export type Share = { value: string; label: string; count: number; percent: number; /** % no conjunto de referência. */ basePercent: number | null };

function count(list: Facts[], key: string) {
  const informed = list.filter((facts) => facts[key]?.length);
  const counts = new Map<string, number>();
  for (const facts of informed) for (const value of facts[key]!) counts.set(value, (counts.get(value) ?? 0) + 1);
  return { informed: informed.length, counts };
}

/** Percentuais sobre quem informou, não sobre todos: vazio não é "não". */
export function distribution(attribute: Attribute, group: Facts[], base: Facts[] | null) {
  const own = count(group, attribute.key);
  const all = base ? count(base, attribute.key) : null;
  const shares: Share[] = [...own.counts].map(([value, total]) => ({
    value, label: labelOf(attribute, value), count: total, percent: Math.round((total / own.informed) * 100),
    basePercent: all?.informed ? Math.round(((all.counts.get(value) ?? 0) / all.informed) * 100) : null,
  })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "pt-BR"));
  return { informed: own.informed, shares };
}
