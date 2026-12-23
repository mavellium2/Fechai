import { formatBRL } from "@/lib/format";
import { WEEKDAYS } from "@/modules/agent-profile/fields";
import type { BusinessFacts } from "@/modules/business-profile/types";
import { cleanOwnerText } from "./sanitize";
import type { BuilderOutput, ReviewProblem } from "./types";

/**
 * Os fatos da empresa de dois jeitos: para a revisora conferir (com valores) e para
 * a construtora saber o que existe (sem nenhum valor). Os valores nunca entram nas
 * camadas dela: o motor insere a camada 4 a cada turno.
 */

/** O que existe, sem valor: nomes dos serviços e se há endereço, horário, pagamento e convênios. */
export function factsExistence(facts: BusinessFacts): string {
  const names = facts.services.map((service) => cleanOwnerText(service.name)).filter(Boolean);
  return [
    `Serviços cadastrados: ${names.length ? names.join("; ") : "nenhum"} (os preços são inseridos pelo sistema)`,
    `Endereço: ${facts.address ? "informado" : "não informado"} (inserido pelo sistema)`,
    `Horário da empresa: ${Object.keys(facts.businessHours).length ? "informado" : "não informado"} (inserido pelo sistema)`,
    `Formas de pagamento: ${facts.payment.length ? "informadas" : "não informadas"}`,
    `Convênios: ${facts.insurances.length ? "informados" : "não informados"}`,
  ].join("\n");
}

/** Fatos completos, só para a revisora. */
export function factsForReviewer(facts: BusinessFacts): string {
  const lines: string[] = [];
  if (facts.address) lines.push(`Endereço: ${cleanOwnerText(facts.address)}`);
  const services = facts.services.map((s) => `${cleanOwnerText(s.name)}${s.priceCents != null ? ` (${formatBRL(s.priceCents)})` : ""}`);
  if (services.length) lines.push(`Serviços: ${services.join("; ")}`);
  if (facts.payment.length) lines.push(`Pagamento: ${facts.payment.map((t) => cleanOwnerText(t)).join(", ")}`);
  if (facts.insurances.length) lines.push(`Convênios: ${facts.insurances.map((t) => cleanOwnerText(t)).join(", ")}`);
  const hours = WEEKDAYS.flatMap(({ value, label }) => {
    const day = facts.businessHours[value];
    return day ? [`${label} ${day.open}-${day.close}`] : [];
  });
  if (hours.length) lines.push(`Horário: ${hours.join(", ")}`);
  return lines.join("\n") || "(nenhum fato cadastrado)";
}

const PRICE = /R\$\s*\d|\d\s*reais\b/i;
const CLOCK = /\b([01]?\d|2[0-3])(:[0-5]\d|\s?h([0-5]\d)?\b)/i;

/**
 * Confere se a construtora pôs preço, horário ou endereço nas camadas dela. Só olha
 * o que o agente diz (a fala da pessoa nos exemplos pode ter número). Cada achado
 * volta como problema para a correção.
 */
export function factLeaks(output: BuilderOutput, facts: BusinessFacts): ReviewProblem[] {
  const spoken: [string, string][] = [
    ["quem_e", output.quem_e],
    ["missao", output.missao],
    ["conhecimento_do_ramo", output.conhecimento_do_ramo],
    ["como_conduzir", output.como_conduzir.join("\n")],
    ["exemplos", output.exemplos.map((e) => e.agente).join("\n")],
  ];
  const address = facts.address ? cleanOwnerText(facts.address).toLowerCase() : "";
  const problems: ReviewProblem[] = [];
  for (const [layer, text] of spoken) {
    const lower = text.toLowerCase();
    if (PRICE.test(text)) problems.push({ camada: layer, motivo: "Tem preço escrito.", correcao: "Remova o valor: o sistema insere os preços dos fatos separadamente." });
    if (CLOCK.test(text)) problems.push({ camada: layer, motivo: "Tem horário escrito.", correcao: "Remova o horário: o sistema insere o horário da empresa separadamente." });
    if (address.length >= 6 && lower.includes(address)) problems.push({ camada: layer, motivo: "Tem o endereço escrito.", correcao: "Remova o endereço: o sistema o insere separadamente." });
  }
  return problems;
}
