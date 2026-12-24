"use client";

import { useState } from "react";
import { Table2 } from "lucide-react";
import { ChartAxisY } from "@/components/charts/ChartAxisY";
import { chartColor } from "@/components/charts/palette";
import { actionFocus } from "@/components/ui/action";
import { DataTable } from "@/components/ui/data-table";
import { Disclosure } from "@/components/ui/disclosure";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { cn } from "@/lib/utils";
import type { EvolutionTimelinePoint } from "@/modules/agent-intelligence/types";
import { EVOLUTION_SERIES, MAX_MONTHS, axisScale, evolutionRows, evolutionSummary, monthName, monthTitle, type EvolutionMode, type EvolutionRow, type EvolutionSeriesKey, type EvolutionSummary } from "./evolution-chart";

type Hidden = ReadonlySet<EvolutionSeriesKey>;
const NONE: Hidden = new Set();
const MODES: { value: EvolutionMode; label: string }[] = [{ value: "mes", label: "Por mês" }, { value: "acumulado", label: "Acumulado" }];
const muted = "text-neutral panel:text-white/60";
const strong = "text-ink panel:text-white";
const number = (value: number) => value.toLocaleString("pt-BR");

/** Resumo, legenda e filtro no mesmo lugar. Fica parado: um balão cobriria as abas e as colunas vizinhas. */
function Summary({ summary, hidden, onToggle }: { summary: EvolutionSummary; hidden: Hidden; onToggle: (key: EvolutionSeriesKey) => void }) {
  return (
    <div>
      <p className={cn("text-sm first-letter:uppercase", muted)}>{summary.title}</p>
      <p className={cn("mt-1 flex items-baseline gap-2", strong)}>
        <span className="font-display text-[2rem] font-semibold leading-tight tabular-nums">{number(summary.total)}</span>
        <span className={cn("text-sm", muted)}>{summary.total === 1 ? "registro" : "registros"}</span>
      </p>
      <p className={cn("mt-1 text-sm", muted)}>{summary.note}</p>
      <ul className="mt-4 space-y-1" aria-label="Tipos no gráfico">
        {EVOLUTION_SERIES.map((series, index) => {
          const off = hidden.has(series.key);
          const share = off || summary.total === 0 ? 0 : (summary.values[index] / summary.total) * 100;
          return (
            <li key={series.key}>
              <label className="block cursor-pointer rounded-control py-2">
                <span className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={!off} onChange={() => onToggle(series.key)} className={cn("h-4 w-4 shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2", actionFocus)} style={{ accentColor: chartColor(index) }} />
                  <span className={cn("min-w-0 flex-1", off ? muted : strong)}>{series.label}</span>
                  <span className={cn("font-medium tabular-nums", off ? muted : strong)}>{number(summary.values[index])}</span>
                </span>
                <span aria-hidden className="mt-2 block h-1 overflow-hidden rounded-full bg-ink/5 panel:bg-white/10">
                  <span className="block h-full rounded-full transition-[width] duration-200 motion-reduce:transition-none" style={{ width: `${share}%`, backgroundColor: chartColor(index) }} />
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** As partes ficam sempre montadas: é o que deixa a coluna crescer ao trocar de visão ou esconder um tipo. */
function Stack({ row, max, hidden, crowded }: { row: EvolutionRow; max: number; hidden: Hidden; crowded: boolean }) {
  const heights = row.values.map((value, index) => (hidden.has(EVOLUTION_SERIES[index].key) ? 0 : (value / max) * 100));
  const move = "transition-[height,bottom] duration-300 ease-out motion-reduce:transition-none";
  return (
    <span className="relative block h-56 w-full max-w-14 @3xl:h-64">
      {heights.map((height, index) => (
        <span
          key={EVOLUTION_SERIES[index].key}
          className={cn("absolute inset-x-0 rounded-sm", move)}
          style={{ bottom: `${heights.slice(0, index).reduce((sum, value) => sum + value, 0)}%`, height: height > 0 ? `max(2px, calc(${height}% - 2px))` : 0, backgroundColor: chartColor(index) }}
        />
      ))}
      {row.total > 0 && (
        <span className={cn("absolute left-1/2 mb-1 -translate-x-1/2 text-xs font-medium tabular-nums", move, strong, crowded && "hidden @xl:block")} style={{ bottom: `${(row.total / max) * 100}%` }}>{number(row.total)}</span>
      )}
    </span>
  );
}

function Columns({ rows, hidden, focused, pinned, onHover, onPin }: { rows: EvolutionRow[]; hidden: Hidden; focused: string | null; pinned: string | null; onHover: (key: string | null) => void; onPin: (key: string | null) => void }) {
  const { max, ticks } = axisScale(Math.max(...rows.map((row) => row.total)));
  const crowded = rows.length > 6;
  const january = (row: EvolutionRow | undefined) => Boolean(row?.key.endsWith("-01"));
  return (
    <div className="@container relative min-w-0">
      <div className="absolute inset-x-0 top-7 h-56 @3xl:h-64"><ChartAxisY max={max} ticks={ticks} formatValue={number} /></div>
      <div role="group" aria-label="Meses" className="relative ml-12 flex" onPointerLeave={() => onHover(null)}>
        {rows.map((row, index) => (
          <button
            key={row.key} type="button" aria-pressed={pinned === row.key}
            aria-label={`${monthTitle(row.key)}: ${EVOLUTION_SERIES.map((series, at) => `${series.label} ${number(row.values[at])}`).join(", ")}`}
            onPointerEnter={() => onHover(row.key)} onFocus={() => onHover(row.key)} onBlur={() => onHover(null)}
            onClick={() => onPin(pinned === row.key ? null : row.key)}
            className={cn(
              "flex min-w-0 flex-1 cursor-pointer flex-col items-center rounded-control px-0.5 pb-2 pt-7 transition-colors @xl:px-1",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset", actionFocus,
              pinned === row.key ? "bg-ink/5 panel:bg-white/10" : focused === row.key && "bg-ink/[0.03] panel:bg-white/5",
            )}
          >
            <span className={cn("flex w-full justify-center transition-opacity", focused !== null && focused !== row.key && "opacity-45")}>
              <Stack row={row} max={max} hidden={hidden} crowded={crowded} />
            </span>
            <span className={cn("mt-2 h-8 whitespace-nowrap text-center text-xs leading-4", focused === row.key ? strong : muted)}>
              <span className={cn("block", crowded && index % 2 === 1 && "invisible @xl:visible")}>{monthName(row.key).slice(0, 3)}</span>
              {(january(row) || (index === 0 && !january(rows[1]))) && <span className="block tabular-nums">{row.key.slice(0, 4)}</span>}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Atividade do agente por mês. Passar o mouse mostra o mês no resumo; clicar prende o mês e filtra os acontecimentos. */
export function EvolutionChart({ points, currentKey, pinned, onPin }: { points: EvolutionTimelinePoint[]; currentKey: string; pinned: string | null; onPin: (key: string | null) => void }) {
  const [mode, setMode] = useState<EvolutionMode>("mes");
  const [hidden, setHidden] = useState<Hidden>(NONE);
  const [hovered, setHovered] = useState<string | null>(null);
  const rows = evolutionRows(points, mode, hidden);
  const focused = hovered ?? pinned;
  const summary = evolutionSummary(rows, rows.find((row) => row.key === focused) ?? null, mode, currentKey, points.length > MAX_MONTHS);

  function toggle(key: EvolutionSeriesKey) {
    setHidden((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  return (
    <div className="@container">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className={cn("font-display text-base font-semibold", strong)}>Atividade do agente</h2>
          <p className={cn("mt-1 text-sm", muted)}>Clique em um mês para ver o que aconteceu nele.</p>
        </div>
        <SegmentedControl value={mode} options={MODES} onSelect={setMode} label="Como contar" />
      </div>
      <div className="mt-6 grid gap-6 @4xl:grid-cols-[16rem_minmax(0,1fr)] @4xl:gap-12">
        <Summary summary={summary} hidden={hidden} onToggle={toggle} />
        {hidden.size === EVOLUTION_SERIES.length
          ? <p className={cn("grid min-h-56 place-items-center text-center text-sm", muted)}>Marque um tipo para ver o gráfico.</p>
          : <Columns rows={rows} hidden={hidden} focused={focused} pinned={pinned} onHover={setHovered} onPin={onPin} />}
      </div>
      <Disclosure label="Ver em tabela" openLabel="Ocultar tabela" icon={Table2} className="mt-4">
        <div className="mt-4">
          <DataTable
            caption={mode === "acumulado" ? "Total acumulado até cada mês" : "Atividade por mês"}
            head={["Mês", ...EVOLUTION_SERIES.map((series) => series.label), "Total"]}
            rows={evolutionRows(points, mode, NONE).reverse().map((row) => ({ id: row.key, cells: [monthTitle(row.key), ...row.values.map(number), number(row.total)] }))}
          />
        </div>
      </Disclosure>
    </div>
  );
}
