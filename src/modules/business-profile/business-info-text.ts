/** Informações do negócio: leitura do que está salvo e o bloco que vai para o prompt. Só regra, sem banco. */
import { formatBRL } from "@/lib/format";
type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

function asObject(value: Json): { [key: string]: Json } {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

export const BUSINESS_INFO_KEY = "business_info";
export const PRICE_RULES = ["sim", "a_partir_de", "nao"] as const;
export type PriceRule = (typeof PRICE_RULES)[number];

export type BusinessInfo = {
  address: string;
  /** Preço em centavos; `null` = sem preço informado. */
  services: { name: string; priceCents: number | null }[];
  payment: string[];
  insurances: string[];
  canQuotePrice: PriceRule | "";
};

export const EMPTY_INFO: BusinessInfo = { address: "", services: [], payment: [], insurances: [], canQuotePrice: "" };

const BLOCK_START = "Informações do negócio (mantidas pelo assistente de configuração):";
const BLOCK_END = "(fim das informações do negócio)";

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const strings = (value: unknown, max: number) =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string").map((v) => oneLine(v).slice(0, max)).filter(Boolean) : [];

/** Lê o que está guardado (config da ação) sem confiar na forma. */
export function parseBusinessInfo(raw: unknown): BusinessInfo {
  const c = asObject((raw ?? {}) as Json);
  const services = (Array.isArray(c.services) ? c.services : []).flatMap((item) => {
    const s = asObject(item as Json);
    const name = typeof s.name === "string" ? oneLine(s.name).slice(0, 80) : "";
    const cents = s.priceCents;
    if (!name) return [];
    return [{ name, priceCents: typeof cents === "number" && Number.isInteger(cents) && cents >= 0 ? cents : null }];
  });
  return {
    address: typeof c.address === "string" ? oneLine(c.address).slice(0, 200) : "",
    services,
    payment: strings(c.payment, 40),
    insurances: strings(c.insurances, 60),
    canQuotePrice: PRICE_RULES.find((r) => r === c.canQuotePrice) ?? "",
  };
}

function priceRuleText(rule: BusinessInfo["canQuotePrice"]): string {
  if (rule === "sim") return "Pode informar os valores escritos nestas instruções. Nunca informe um valor que não esteja escrito aqui.";
  if (rule === "a_partir_de") return "Ao falar de preço, diga sempre “a partir de” antes do valor escrito nestas instruções, e que o valor final é definido pela equipe.";
  return "Nunca informe preços, faixas nem estimativas, mesmo que insistam: diga que os valores são passados pela equipe.";
}

/**
 * Bloco que o agente lê (dentro de `persona.offer`). Sem permissão de falar preço,
 * o valor nem entra no texto: o modelo não pode vazar o que não recebeu.
 */
export function renderBusinessBlock(info: BusinessInfo): string {
  const quotes = info.canQuotePrice === "sim" || info.canQuotePrice === "a_partir_de";
  const lines: string[] = [];
  if (info.address) lines.push(`- Endereço: ${info.address}`);
  if (info.services.length) {
    const items = info.services.map((s) => (quotes && s.priceCents != null ? `${s.name} (${formatBRL(s.priceCents)})` : s.name));
    lines.push(`- Serviços: ${items.join("; ")}`);
  }
  if (info.payment.length) lines.push(`- Formas de pagamento: ${info.payment.join(", ")}`);
  if (info.insurances.length) lines.push(`- Convênios aceitos: ${info.insurances.join(", ")}`);
  lines.push(`- Preços: ${priceRuleText(info.canQuotePrice)}`);
  return [BLOCK_START, ...lines, BLOCK_END].join("\n");
}

/** Troca só o nosso bloco no texto de "o que oferecer", preservando o que o cliente escreveu. */
export function replaceBusinessBlock(offer: string, info: BusinessInfo): string {
  const start = offer.indexOf(BLOCK_START);
  const end = offer.indexOf(BLOCK_END);
  const block = renderBusinessBlock(info);
  if (start >= 0 && end > start) {
    return `${offer.slice(0, start)}${block}${offer.slice(end + BLOCK_END.length)}`.trim();
  }
  return offer.trim() ? `${offer.trim()}\n\n${block}` : block;
}
