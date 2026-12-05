import type { PlanKey } from "@prisma/client";
import { planOf } from "./plans";

/**
 * Quanto a conta paga em cada data. Os valores combinados (`TenantPrice`) valem
 * a partir de uma data e viram sozinhos. Antes do primeiro, vale o antigo preço
 * negociado (`priceCentsOverride`) ou o de tabela. Não cobra nada: é o registro
 * usado na ficha e nos relatórios. Importável por client component.
 */

export type PriceEntry = { priceCents: number; startsOn: string };
export type PriceSource = { planKey?: PlanKey | null; priceCentsOverride?: number | null; prices?: PriceEntry[] };

/** `day` é "AAAA-MM-DD". `agreed` diz qual registro vale; null = o valor de antes deles. */
export function priceOn(source: PriceSource, day: string): { priceCents: number; agreed: PriceEntry | null; negotiated: boolean } {
  let agreed: PriceEntry | null = null;
  for (const entry of source.prices ?? []) {
    if (entry.startsOn <= day && (!agreed || entry.startsOn > agreed.startsOn)) agreed = entry;
  }
  if (agreed) return { priceCents: agreed.priceCents, agreed, negotiated: true };
  const override = source.priceCentsOverride;
  return { priceCents: override ?? planOf(source.planKey).priceCents, agreed: null, negotiated: override != null };
}

/** O próximo valor já combinado depois de `day`. */
export function nextPrice(source: PriceSource, day: string): PriceEntry | null {
  return (source.prices ?? []).filter((entry) => entry.startsOn > day).sort((a, b) => a.startsOn.localeCompare(b.startsOn))[0] ?? null;
}

/** Último dia de "AAAA-MM": o mês é cobrado pelo valor em vigor no fim dele. */
export function monthEnd(month: string): string {
  const [year, number] = month.split("-").map(Number);
  return `${month}-${String(new Date(Date.UTC(year!, number!, 0)).getUTCDate()).padStart(2, "0")}`;
}

/** Soma dos meses de calendário de `from` a `to` (inclusive), cada um pelo seu valor. */
export function priceOverMonths(source: PriceSource, from: { year: number; month: number }, to: { year: number; month: number }): { months: number; totalCents: number } {
  const months = Math.max(1, (to.year - from.year) * 12 + (to.month - from.month) + 1);
  let totalCents = 0;
  for (let index = 0; index < months; index++) {
    const date = new Date(Date.UTC(to.year, to.month - 1 - index, 1));
    totalCents += priceOn(source, monthEnd(date.toISOString().slice(0, 7))).priceCents;
  }
  return { months, totalCents };
}
