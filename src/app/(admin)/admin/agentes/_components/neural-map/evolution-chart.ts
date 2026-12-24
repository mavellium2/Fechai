import { dayKeyInZone } from "@/lib/time";
import type { EvolutionTimelinePoint } from "@/modules/agent-intelligence/types";

/** Contas do gráfico de evolução, sem React, para testar sem tela. */

export const EVOLUTION_SERIES = [
  { key: "knowledgeAdded", label: "Documentos" },
  { key: "learningsConsolidated", label: "Aprendizados" },
  { key: "configChanges", label: "Mudanças no agente" },
] as const;

export type EvolutionSeriesKey = (typeof EVOLUTION_SERIES)[number]["key"];
export type EvolutionMode = "mes" | "acumulado";
/** `values` segue a ordem de `EVOLUTION_SERIES`; `total` e `previousTotal` só somam o que está visível. */
export type EvolutionRow = { key: string; values: number[]; total: number; previousTotal: number | null };

export const MAX_MONTHS = 12;
const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

export const monthName = (key: string) => MONTHS[Number(key.slice(5, 7)) - 1];
export const monthTitle = (key: string) => `${monthName(key)} de ${key.slice(0, 4)}`;
/** Mês de Brasília, o mesmo recorte da contagem no servidor. */
export const monthKeyOf = (iso: string) => dayKeyInZone(new Date(iso), "America/Sao_Paulo").slice(0, 7);

/** Acumula desde o primeiro registro e só depois corta: o total não pode encolher quando passa de 12 meses. */
export function evolutionRows(points: readonly EvolutionTimelinePoint[], mode: EvolutionMode, hidden: ReadonlySet<EvolutionSeriesKey>): EvolutionRow[] {
  const running = EVOLUTION_SERIES.map(() => 0);
  let previousTotal: number | null = null;
  const rows = points.map((point) => {
    const values = EVOLUTION_SERIES.map((series, index) => {
      running[index] += point[series.key];
      return mode === "acumulado" ? running[index] : point[series.key];
    });
    const total = values.reduce((sum, value, index) => (hidden.has(EVOLUTION_SERIES[index].key) ? sum : sum + value), 0);
    const row = { key: point.periodKey, values, total, previousTotal };
    previousTotal = total;
    return row;
  });
  return rows.slice(-MAX_MONTHS);
}

/** Eixo com números inteiros e pouca sobra: pico 6 vai até 6, e não até 10. */
export function axisScale(peak: number): { max: number; ticks: number[] } {
  const top = Math.max(1, peak);
  const rough = Math.max(1, top / 5);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((value) => Number.isInteger(value) && value >= rough)!;
  const count = Math.ceil(top / step);
  return { max: count * step, ticks: Array.from({ length: count + 1 }, (_, index) => index * step) };
}

export type EvolutionSummary = { title: string; values: number[]; total: number; note: string };

function monthNote(row: EvolutionRow, mode: EvolutionMode, currentKey: string): string {
  if (row.previousTotal === null) return "Primeiro mês com registro.";
  const diff = row.total - row.previousTotal;
  const month = Number(row.key.slice(5, 7));
  const previous = MONTHS[(month + 10) % 12];
  if (mode === "acumulado") return diff === 0 ? `Nada novo em ${monthName(row.key)}.` : `${diff.toLocaleString("pt-BR")} a mais que no fim de ${previous}.`;
  // Mês pela metade contra mês inteiro pareceria queda.
  if (row.key === currentKey) return "Mês em andamento.";
  if (diff === 0) return `Igual a ${previous}.`;
  return `${Math.abs(diff).toLocaleString("pt-BR")} a ${diff > 0 ? "mais" : "menos"} que em ${previous}.`;
}

/** O que o resumo diz: um mês, ou o período inteiro quando nenhum está em foco. */
export function evolutionSummary(rows: readonly EvolutionRow[], focused: EvolutionRow | null, mode: EvolutionMode, currentKey: string, capped: boolean): EvolutionSummary {
  if (focused) {
    return { title: mode === "acumulado" ? `Até ${monthTitle(focused.key)}` : monthTitle(focused.key), values: focused.values, total: focused.total, note: monthNote(focused, mode, currentKey) };
  }
  if (mode === "acumulado") {
    const last = rows[rows.length - 1];
    return { title: "Total até hoje", values: last.values, total: last.total, note: "Tudo desde o primeiro registro." };
  }
  const best = rows.reduce((top, row) => (row.total >= top.total ? row : top));
  return {
    title: capped ? `Últimos ${MAX_MONTHS} meses` : "Todo o período",
    values: EVOLUTION_SERIES.map((_, index) => rows.reduce((sum, row) => sum + row.values[index], 0)),
    total: rows.reduce((sum, row) => sum + row.total, 0),
    note: best.total === 0 ? "Nada registrado." : `Mês mais ativo: ${monthName(best.key)}, com ${best.total.toLocaleString("pt-BR")}.`,
  };
}
