import { ADDRESS_FIELDS, FIELD_LABELS } from "./fields";
import { CONTEXT_LABELS, parseContext } from "./context";
import { insightFields, INSIGHTS, INSIGHT_KEYS } from "./insights";
import { nicheOf } from "./niches";
import { LEGACY_FIELDS, SERVICES } from "./suppliers";

/**
 * Quanto do perfil está preenchido (SDD 6.2). Uma função só, usada na ficha e na
 * lista. Conta o que foi **salvo**; o que o formulário sugere não vale. Campo que
 * não se aplica não entra na conta.
 */

export type CompletenessInput = {
  /** Endereço, que mora no `Tenant`. */
  address: Partial<Record<(typeof ADDRESS_FIELDS)[number], string | null>>;
  profile: (Record<string, unknown> & { context?: unknown }) | null;
  hasPeople: boolean;
  hasMainContact: boolean;
  hasLogo: boolean;
  /** Serviços com empresa (ou "não tem") registrados em `ClientSupplier`. */
  services?: string[];
};

export type CompletenessSection = { title: string; /** `?secao=` da ficha. */ param: string; total: number; missing: string[] };

const PARAMS = { market: "oferta", service: "atendimento", baseline: "ponto-de-partida" } as const;
/** Detalhes que podem não existir: não derrubam a porcentagem. */
const OPTIONAL = new Set(["complement", "followUpOwner", "baselineNotes"]);

const filled = (value: unknown) => value !== null && value !== undefined && value !== "" && !(Array.isArray(value) && !value.length);

function section(title: string, param: string, items: [string, unknown][]): CompletenessSection {
  return { title, param, total: items.length, missing: items.filter(([, value]) => !filled(value)).map(([label]) => label) };
}

export function completeness(input: CompletenessInput) {
  const profile: Record<string, unknown> = input.profile ?? {};
  const context = parseContext(profile.context);
  const field = (key: string): [string, unknown] => [FIELD_LABELS[key]!, profile[key]];
  const stored = (key: string): [string, unknown] => [CONTEXT_LABELS[key]!, context[key]];
  const niche = nicheOf(profile.niche as string | null | undefined);

  const sections = [
    section("Identificação", "identificacao", [
      ...["tradeName", "legalName", "cnpj", "foundedOn", "cnaes"].map(field),
      ...ADDRESS_FIELDS.filter((key) => !OPTIONAL.has(key)).map((key): [string, unknown] => [FIELD_LABELS[key]!, input.address[key]]),
    ]),
    section("Estrutura", "negocio", [
      field("niche"),
      ...(profile.niche === "outro" ? [field("nicheOther")] : []),
      ...(niche?.specialties.length ? [field("specialties")] : []),
      ...(niche?.usesServiceModel ? [field("serviceModel")] : []),
      ...["unitCount", "professionalCount", "attendantCount", "openingHours"].map(field),
    ]),
    ...INSIGHT_KEYS.map((key) => section(INSIGHTS[key].title, PARAMS[key], insightFields(key).filter((item) => !OPTIONAL.has(item.key)).map((item) => stored(item.key)))),
    section("Parceiros e momento", "parceiros", [
      // O texto livre antigo ainda vale até a empresa ser cadastrada.
      ...SERVICES.map((service): [string, unknown] => [service.label, input.services?.includes(service.value) || context[LEGACY_FIELDS[service.value]?.[0] ?? ""] || null]),
      ...["startedOn", "origin", "goals"].map(stored),
    ]),
    section("Equipe", "equipe", [["Pessoas cadastradas", input.hasPeople || null], ["Contato principal", input.hasMainContact || null]]),
    section("Mídias", "midias", [["Logo", input.hasLogo || null]]),
    section("Na Mavellium", "preenchimento", [["Responsável na Mavellium", profile.mavelliumOwnerId]]),
  ];
  const total = sections.reduce((sum, item) => sum + item.total, 0);
  const missing = sections.reduce((sum, item) => sum + item.missing.length, 0);
  // Arredonda para baixo: 100% só com tudo preenchido.
  return { percent: Math.floor(((total - missing) / total) * 100), missing, sections };
}
export type Completeness = ReturnType<typeof completeness>;
