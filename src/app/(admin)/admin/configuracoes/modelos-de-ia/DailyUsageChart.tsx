"use client";

import { useState } from "react";
import { ChartAxisY, niceAxisMax } from "@/components/charts/ChartAxisY";
import { ChartTooltip } from "@/components/charts/ChartTooltip";
import { DataTable } from "@/components/ui/data-table";
import type { DailyUsage } from "@/modules/ai/usage";
import { formatTokens } from "./format-tokens";
import { formatUsd } from "./format-usd";

type ColumnsProps = {
  title: string;
  days: DailyUsage[];
  value: (day: DailyUsage) => number;
  format: (value: number) => string;
  labels: Record<string, string>;
  active: number | null;
  onActive: (index: number | null) => void;
};

/**
 * Gasto e tokens por dia nos últimos 30 dias. São dois gráficos, e não dois
 * eixos num só: as escalas não se comparam. O dia apontado em um fica marcado no
 * outro. Dia sem uso fica sem barra, nunca com um piso.
 */
export function DailyUsageChart({ days, labels }: { days: DailyUsage[]; labels: Record<string, string> }) {
  const [active, setActive] = useState<number | null>(null);
  const hasCost = days.some((day) => day.costMicros !== null);
  const shared = { days, labels, active, onActive: setActive };

  return (
    <div className="space-y-8">
      {hasCost && <Columns {...shared} title="Gasto na DeepSeek" value={(day) => day.costMicros ?? 0} format={formatUsd} />}
      <Columns {...shared} title="Tokens" value={(day) => day.tokens} format={formatTokens} />
      <UsageTable days={days} hasCost={hasCost} />
    </div>
  );
}

function Columns({ title, days, value, format, labels, active, onActive }: ColumnsProps) {
  const [hovering, setHovering] = useState(false);
  const peak = days.reduce((best, day) => (value(day) > value(best) ? day : best), days[0]);
  const max = niceAxisMax(value(peak));
  const current = hovering && active !== null ? days[active] : null;

  function point(index: number) {
    setHovering(true);
    onActive(index);
  }

  return (
    <figure>
      <h4 className="mb-4 text-sm font-medium text-white">{title}</h4>
      <div className="relative">
        <ChartAxisY max={max} formatValue={format} />
        <div className="ml-16">
          <div
            role="img"
            aria-label={`${title} por dia nos últimos 30 dias. Maior valor: ${format(value(peak))} em ${dayName(peak.day)}.`}
            className="relative flex h-40 items-end"
            onPointerLeave={() => {
              setHovering(false);
              onActive(null);
            }}
          >
            {days.map((day, index) => (
              <div
                key={day.day}
                className="flex h-full min-w-0 flex-1 items-end justify-center px-px"
                onPointerMove={() => point(index)}
                onPointerDown={() => point(index)}
              >
                <div
                  className={`w-full max-w-6 rounded-t transition-opacity ${active === null || active === index ? "" : "opacity-50"}`}
                  style={{ height: `${(value(day) / max) * 100}%`, backgroundColor: "var(--chart-1)" }}
                />
              </div>
            ))}
            {current && (
              <ChartTooltip left={((active! + 0.5) / days.length) * 100} content={{ title: dayName(current.day), rows: tooltipRows(current, labels) }} />
            )}
          </div>
        </div>
      </div>
      <figcaption className="ml-16 mt-2 flex justify-between gap-4 text-xs tabular-nums text-white/60">
        <span>{dayName(days[0].day)}</span>
        <span>Hoje</span>
      </figcaption>
    </figure>
  );
}

function UsageTable({ days, hasCost }: { days: DailyUsage[]; hasCost: boolean }) {
  const used = days.filter((day) => day.tokens > 0).reverse();
  return (
    <details className="text-sm">
      <summary className="w-fit cursor-pointer rounded-control font-medium text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris">
        Ver em tabela
      </summary>
      <div className="mt-4">
        <DataTable
          caption="Uso por dia"
          head={["Dia", ...(hasCost ? ["Gasto"] : []), "Tokens", "Chamadas"]}
          rows={used.map((day) => ({
            id: day.day,
            cells: [
              dayName(day.day),
              ...(hasCost ? [costLabel(day)] : []),
              day.tokens.toLocaleString("pt-BR"),
              day.requests.toLocaleString("pt-BR"),
            ],
          }))}
        />
      </div>
    </details>
  );
}

function tooltipRows(day: DailyUsage, labels: Record<string, string>) {
  return [
    ...(day.costMicros === null ? [] : [{ label: "Gasto", value: costLabel(day) }]),
    { label: "Tokens", value: formatTokens(day.tokens) },
    { label: "Chamadas", value: day.requests.toLocaleString("pt-BR") },
    // Com um provedor só, o número dele repetiria o total.
    ...(day.providers.length > 1
      ? day.providers.map((p) => ({ label: labels[p.provider] ?? p.provider, value: formatTokens(p.tokens) }))
      : []),
  ];
}

function costLabel(day: DailyUsage) {
  if (day.costMicros === null) return "Sem registro";
  return `${day.costEstimated ? "≈ " : ""}${formatUsd(day.costMicros)}`;
}

/** O dia já vem fechado em UTC; converter para o fuso do painel mostraria a véspera. */
function dayName(day: string) {
  return new Date(day).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });
}
