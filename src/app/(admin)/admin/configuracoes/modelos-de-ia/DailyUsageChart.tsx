"use client";

import { useState } from "react";
import { ChartAxisY, niceAxisMax } from "@/components/charts/ChartAxisY";
import { ChartTooltip } from "@/components/charts/ChartTooltip";
import { DataTable } from "@/components/ui/data-table";
import type { DailyUsage } from "@/modules/ai/usage";
import { formatTokens } from "./format-tokens";

/**
 * Tokens por dia nos últimos 30 dias. Uma série só; quem respondeu em cada dia
 * aparece no balão e na tabela. Dia sem uso fica sem barra, nunca com um piso.
 */
export function DailyUsageChart({ days, labels }: { days: DailyUsage[]; labels: Record<string, string> }) {
  const [active, setActive] = useState<number | null>(null);
  const peak = days.reduce((best, day) => (day.tokens > best.tokens ? day : best), days[0]);
  const max = niceAxisMax(peak.tokens);
  const current = active === null ? null : days[active];
  const used = days.filter((day) => day.tokens > 0);

  return (
    <figure>
      <div className="relative">
        <ChartAxisY max={max} formatValue={formatTokens} />
        <div className="ml-14">
          <div
            role="img"
            aria-label={`Tokens por dia nos últimos 30 dias. Maior uso: ${formatTokens(peak.tokens)} em ${dayName(peak.day)}.`}
            className="relative flex h-44 items-end"
            onPointerLeave={() => setActive(null)}
          >
            {days.map((day, index) => (
              <div
                key={day.day}
                className="flex h-full min-w-0 flex-1 items-end justify-center px-px"
                onPointerMove={() => setActive(index)}
                onPointerDown={() => setActive(index)}
              >
                <div
                  className={`w-full max-w-6 rounded-t transition-opacity ${active === null || active === index ? "" : "opacity-50"}`}
                  style={{ height: `${(day.tokens / max) * 100}%`, backgroundColor: "var(--chart-1)" }}
                />
              </div>
            ))}
            {current && (
              <ChartTooltip
                left={((active! + 0.5) / days.length) * 100}
                content={{
                  title: dayName(current.day),
                  rows: [
                    { label: "Tokens", value: formatTokens(current.tokens) },
                    { label: "Chamadas", value: current.requests.toLocaleString("pt-BR") },
                    ...current.providers.map((p) => ({ label: labels[p.provider] ?? p.provider, value: formatTokens(p.tokens) })),
                  ],
                }}
              />
            )}
          </div>
        </div>
      </div>
      <figcaption className="ml-14 mt-2 flex justify-between gap-4 text-xs tabular-nums text-white/60">
        <span>{dayName(days[0].day)}</span>
        <span>Hoje</span>
      </figcaption>

      <details className="mt-4 text-sm">
        <summary className="w-fit cursor-pointer rounded-control font-medium text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris">
          Ver em tabela
        </summary>
        <div className="mt-4">
          <DataTable
            caption="Tokens e chamadas por dia"
            head={["Dia", "Tokens", "Chamadas"]}
            rows={[...used].reverse().map((day) => ({
              id: day.day,
              cells: [dayName(day.day), day.tokens.toLocaleString("pt-BR"), day.requests.toLocaleString("pt-BR")],
            }))}
          />
        </div>
      </details>
    </figure>
  );
}

/** O dia já vem fechado em UTC; converter para o fuso do painel mostraria a véspera. */
function dayName(day: string) {
  return new Date(day).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });
}
