import { formatBRL } from "@/lib/format";
import type { BusinessFacts } from "@/modules/business-profile/types";
import { renderBusinessBlock, EMPTY_INFO } from "@/modules/business-profile/business-info-text";
import { WEEKDAYS, type Weekday } from "@/modules/agent-profile/fields";

/**
 * Camada 4 do prompt, "Fatos da empresa" (docs/SDD/roteiro-de-entrada.md).
 * O sistema monta o bloco a cada turno a partir do Perfil da conta; a persona
 * não o carrega. Só regra, sem banco.
 */

/** Regra de preço da ficha ("Pode falar preço"). Ausente ou desconhecida = não falar. */
export type QuotePriceRule = "sim" | "a_partir_de" | "nao";

export function quotePriceRuleOf(value: unknown): QuotePriceRule {
  return value === "sim" || value === "a_partir_de" ? value : "nao";
}

/** Regra de preço do agente (B5 da ficha do agente) na regra do bloco de fatos. */
const BRIEF_PRICE_RULE = { valor: "sim", a_partir_de: "a_partir_de", nao_fala: "nao", depende: "a_partir_de" } as const satisfies Record<string, QuotePriceRule>;

/** `null` quando o agente não definiu a regra: vale a da ficha da conta. */
export function briefPriceRule(policy: unknown): QuotePriceRule | null {
  return typeof policy === "string" && Object.hasOwn(BRIEF_PRICE_RULE, policy) ? BRIEF_PRICE_RULE[policy as keyof typeof BRIEF_PRICE_RULE] : null;
}

export const COMPANY_FACTS_FALLBACK = "Se a informação não estiver aqui, diga que vai confirmar com a equipe.";

const DAY_NAMES: Record<Weekday, string> = {
  seg: "Segunda", ter: "Terça", qua: "Quarta", qui: "Quinta", sex: "Sexta", sab: "Sábado", dom: "Domingo",
};

/** Texto do dono em uma linha, sem `<` nem `>`: nada que feche ou abra uma tag no prompt. */
const clean = (text: string) => text.replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
const cleanList = (items: string[]) => items.map(clean).filter(Boolean);

export function renderCompanyFacts(
  facts: BusinessFacts,
  { canQuotePrice, timezone }: { canQuotePrice: QuotePriceRule; timezone?: string },
): string {
  const lines: string[] = [];
  const address = clean(facts.address ?? "");
  if (address) lines.push(`- Endereço: ${address}`);

  const services = facts.services.flatMap((service) => {
    const name = clean(service.name);
    if (!name) return [];
    if (service.priceCents == null || canQuotePrice === "nao") return [name];
    const price = formatBRL(service.priceCents);
    return [canQuotePrice === "a_partir_de" ? `${name} (a partir de ${price})` : `${name} (${price})`];
  });
  if (services.length) lines.push(`- Serviços: ${services.join("; ")}`);

  const payment = cleanList(facts.payment);
  if (payment.length) lines.push(`- Pagamento: ${payment.join(", ")}`);
  const insurances = cleanList(facts.insurances);
  if (insurances.length) lines.push(`- Convênios: ${insurances.join(", ")}`);

  const days = WEEKDAYS.flatMap(({ value }) => {
    const range = facts.businessHours[value];
    return range ? [`  - ${DAY_NAMES[value]}: ${range.open}–${range.close}`] : [];
  });
  if (days.length) lines.push(`- Horário de atendimento da empresa${timezone ? ` (fuso ${clean(timezone)})` : ""}:`, ...days);

  if (!lines.length) return "";
  return ["Fatos da empresa:", ...lines, COMPANY_FACTS_FALLBACK].join("\n");
}

// Os marcadores do bloco antigo não são exportados por business-info-text.ts;
// o bloco vazio os traz na primeira e na última linha, então não há cópia deles.
const OLD_BLOCK_LINES = renderBusinessBlock(EMPTY_INFO).split("\n");
const OLD_BLOCK_START = OLD_BLOCK_LINES[0];
const OLD_BLOCK_END = OLD_BLOCK_LINES[OLD_BLOCK_LINES.length - 1];

/**
 * Tira de um texto (o "o que oferecer" ou o prompt composto) o bloco "Informações
 * do negócio" que o assistente gravava, preservando o que o dono escreveu.
 * Sem o par de marcadores, devolve o texto como veio.
 */
export function stripBusinessInfoBlock(text: string): string {
  const start = text.indexOf(OLD_BLOCK_START);
  if (start < 0) return text;
  const end = text.indexOf(OLD_BLOCK_END, start);
  if (end < 0) return text;
  let before = text.slice(0, start).trimEnd();
  let after = text.slice(end + OLD_BLOCK_END.length);
  // O prompt composto escreve "Você deve oferecer/explicar: <offer>." e o bloco fica no fim do offer.
  const dot = after.startsWith(".");
  if (dot) after = after.slice(1);
  if (/(^|\n)Você deve oferecer\/explicar:$/.test(before)) before = before.replace(/(^|\n)Você deve oferecer\/explicar:$/, "").trimEnd();
  else if (dot) before += ".";
  after = after.trimStart();
  return before && after ? `${before}\n${after}` : before || after;
}
