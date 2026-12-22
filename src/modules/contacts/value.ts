/**
 * Quanto o contato (o número, com todos os pacientes) já aprovou e o que está
 * em aberto. O Fechai não tem o valor pago, só o aprovado. Puro.
 */
export type ValueQuote = { status: string; happenedAt: Date; valueCents: number | null; patientName: string | null };
export type ValueDeal = { source: string; valueCents: number | null; openedAt: Date; outcome: string };

export const nameKey = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Orçamento aberto há mais de um ano já não é uma negociação. */
const QUOTE_ALIVE_MS = 365 * 86_400_000;

/**
 * Orçamentos que ainda dá para fechar: abertos há até um ano e sem aprovação
 * posterior do mesmo paciente, que costuma ser a versão escolhida. Do mais novo
 * ao mais antigo.
 */
export function pendingQuotes<T extends ValueQuote>(quotes: T[], now = new Date()): T[] {
  const approvedAt = new Map<string, number>();
  for (const quote of quotes) {
    if (quote.status !== "aprovado") continue;
    const key = nameKey(quote.patientName ?? "");
    approvedAt.set(key, Math.max(approvedAt.get(key) ?? 0, +quote.happenedAt));
  }
  return quotes
    .filter((quote) => quote.status === "aberto" && +now - +quote.happenedAt <= QUOTE_ALIVE_MS
      && +quote.happenedAt > (approvedAt.get(nameKey(quote.patientName ?? "")) ?? 0))
    .sort((a, b) => +b.happenedAt - +a.happenedAt);
}

/**
 * O orçamento é a fonte. Oportunidade criada por integração é cópia dele; a
 * lançada à mão só conta para quem não tem orçamento, porque não há ligação
 * entre as duas para saber se são o mesmo negócio.
 */
export function contactValue(quotes: ValueQuote[], deals: ValueDeal[], now = new Date()) {
  const items = quotes.length
    ? [
        ...quotes.filter(({ status }) => status === "aprovado").map((quote) => ({ name: quote.patientName, approved: quote.valueCents ?? 0, open: 0, at: quote.happenedAt })),
        ...pendingQuotes(quotes, now).map((quote) => ({ name: quote.patientName, approved: 0, open: quote.valueCents ?? 0, at: quote.happenedAt })),
      ]
    : deals.filter((deal) => deal.source !== "integration" && (deal.outcome === "won" || deal.outcome === "open")).map((deal) => ({
        name: null, approved: deal.outcome === "won" ? deal.valueCents ?? 0 : 0, open: deal.outcome === "open" ? deal.valueCents ?? 0 : 0, at: deal.openedAt,
      }));
  const people = new Map<string, { name: string | null; approvedCents: number; openCents: number }>();
  for (const item of items) {
    const key = nameKey(item.name ?? "");
    const person = people.get(key) ?? { name: item.name?.trim() || null, approvedCents: 0, openCents: 0 };
    person.approvedCents += item.approved;
    person.openCents += item.open;
    people.set(key, person);
  }
  const patients = [...people.values()].filter((person) => person.approvedCents || person.openCents)
    .sort((a, b) => b.approvedCents - a.approvedCents || b.openCents - a.openCents);
  // "Desde" é o primeiro registro que o Fechai tem, não só o que somou.
  const dates = [...quotes.map(({ happenedAt }) => +happenedAt), ...(quotes.length ? [] : items.map(({ at }) => +at))];
  return {
    approvedCents: patients.reduce((total, person) => total + person.approvedCents, 0),
    openCents: patients.reduce((total, person) => total + person.openCents, 0),
    since: dates.length ? new Date(Math.min(...dates)) : null,
    patients,
  };
}
