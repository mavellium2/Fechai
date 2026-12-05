import municipalities from "@/modules/lead-insights/municipalities.json";
import { normalizeCity } from "@/modules/lead-insights/city";

/**
 * Endereço do contato: um conjunto de campos só. O que o contato **disse** na
 * conversa (`{{endereco}}` e a cidade registrada pelo agente) preenche esses
 * campos enquanto a equipe não mexer neles (`Lead.addressEditedAt`).
 * Só reconhece o que é certo; o resto a tela mostra como foi dito.
 */

export const ADDRESS_KEYS = ["zipCode", "street", "addressNumber", "complement", "neighborhood", "city", "state"] as const;
export type Address = Record<(typeof ADDRESS_KEYS)[number], string | null>;

/** Municípios do IBGE, por nome exato (sem acento nem caixa). */
const cities = new Map((municipalities as string[]).map((city) => [normalizeCity(city)!, city]));
const UFS = new Set("AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" "));
const LEAD_IN = /^.*?\b(?:moro|resido|sou|fico|estou)\s+(?:aqui\s+)?(?:na\s+cidade\s+de|em|de|no|na)\s+/iu;
const STREET = /^(?:rua|r\.|avenida|av\.?|travessa|alameda|estrada|rodovia|praça|praca)\s/iu;

const knownCity = (text: string) => {
  const key = normalizeCity(text);
  return key ? cities.get(key) ?? null : null;
};

/** Lê o que der de um endereço dito em texto livre. Sem certeza, não preenche. */
export function addressFromText(raw: string | null | undefined): Partial<Address> {
  let text = raw?.trim() ?? "";
  if (!text) return {};
  const found: Partial<Address> = {};
  const cep = text.match(/\b(\d{5})-?(\d{3})\b/);
  if (cep) {
    found.zipCode = `${cep[1]}${cep[2]}`;
    text = text.replace(cep[0], " ").replace(/\bcep\b:?/i, " ");
  }
  const parts = text.split(/[,;|\n/]|\s[-–]\s/).map((part) => part.trim().replace(/[.!]+$/, "")).filter(Boolean);
  parts.forEach((part, index) => {
    const upper = part.toUpperCase();
    if (UFS.has(upper)) { found.state = upper; return; }
    if (STREET.test(part)) {
      const numbered = part.match(/^(.*?\D)\s+(?:n[º°o.]*\s*)?(\d{1,6}[a-z]?)$/iu);
      found.street = (numbered?.[1] ?? part).trim();
      if (numbered) found.addressNumber = numbered[2]!;
      return;
    }
    const number = part.match(/^(?:n[º°o.]*\s*|n[úu]mero\s+)?(\d{1,6}[a-z]?)$/iu);
    if (number && found.street && index > 0) { found.addressNumber = number[1]!; return; }
    const district = part.match(/^(?:no\s+)?bairro\s+(.+)$/iu);
    if (district) { found.neighborhood = district[1]!; return; }
    // "Marília SP", "moro em Marília": a UF colada e o começo da frase saem.
    const spoken = part.replace(LEAD_IN, "").replace(/^(?:em|na cidade de|cidade de|cidade)\s+/iu, "");
    const suffix = spoken.match(/\s([A-Za-z]{2})$/)?.[1]?.toUpperCase();
    const city = knownCity(spoken);
    // A última cidade reconhecida vale: nomes de bairro costumam vir antes.
    if (city) {
      found.city = city;
      if (suffix && UFS.has(suffix)) found.state = suffix;
    }
  });
  return found;
}

/**
 * O endereço que vale. Sem edição da equipe, o que o contato disse entra por
 * cima; se ele disse outra cidade, o resto do endereço antigo não é misturado.
 */
export function effectiveAddress(
  lead: Partial<Address> & { addressEditedAt?: Date | null },
  said: { endereco?: string | null; city?: string | null },
): Address {
  const stored = Object.fromEntries(ADDRESS_KEYS.map((key) => [key, lead[key] ?? null])) as Address;
  if (lead.addressEditedAt) return stored;
  const heard = addressFromText(said.endereco);
  const city = heard.city ?? (said.city ? knownCity(said.city) : null);
  if (city) heard.city = city;
  if (!Object.keys(heard).length) return stored;
  const moved = Boolean(heard.city && stored.city && normalizeCity(heard.city) !== normalizeCity(stored.city));
  const base = moved ? (Object.fromEntries(ADDRESS_KEYS.map((key) => [key, null])) as Address) : stored;
  return { ...base, ...heard };
}

export const sameAddress = (a: Address, b: Address) => ADDRESS_KEYS.every((key) => (a[key] ?? "") === (b[key] ?? ""));

/** Uma linha, para guardar em `{{endereco}}` o que a equipe confirmou. */
export function addressLine(address: Address) {
  const street = [address.street, address.addressNumber, address.complement].filter(Boolean).join(", ");
  const place = [address.city, address.state].filter(Boolean).join(" - ");
  const zip = address.zipCode ? `CEP ${address.zipCode.replace(/^(\d{5})(\d{3})$/, "$1-$2")}` : "";
  return [street, address.neighborhood, place, zip].filter(Boolean).join(", ");
}
