"use client";

import { useEffect, useMemo, useState } from "react";
import { Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { NeuralNode } from "@/modules/agent-intelligence/types";
import { timelineStops } from "./graph-filter";

const day = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
/** A história inteira passa em uns 8 segundos, com poucos dias ou com meses. */
const pace = (stops: number) => Math.min(700, Math.max(90, 8_000 / stops));

/** Volta o agente no tempo e mostra os ramos crescendo até hoje. */
export function TimeScrubber({ nodes, cutoff, onChange, reducedMotion }: { nodes: NeuralNode[]; cutoff: string | null; onChange: (cutoff: string | null) => void; reducedMotion: boolean }) {
  const stops = useMemo(() => timelineStops(nodes), [nodes]);
  const last = stops.length - 1;
  const found = cutoff ? stops.findIndex((stop) => stop >= cutoff) : last;
  const index = found < 0 ? last : found;
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => {
      const next = index + 1;
      onChange(next >= last ? null : stops[next]);
      if (next >= last) setPlaying(false);
    }, reducedMotion ? 1_200 : pace(stops.length));
    return () => window.clearTimeout(timer);
  }, [playing, index, last, stops, onChange, reducedMotion]);

  if (stops.length < 2) return null;

  function togglePlay() {
    if (!playing && index >= last) onChange(stops[0]);
    setPlaying(!playing);
  }

  return (
    <div className="flex min-w-0 flex-[1_1_18rem] items-center gap-3">
      <Button type="button" size="sm" variant="action" onClick={togglePlay}>
        {playing ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}{playing ? "Pausar" : "Ver crescer"}
      </Button>
      <input
        type="range" min={0} max={last} value={index} aria-label="Mostrar o agente como era até" aria-valuetext={cutoff ? day(cutoff) : "Hoje"}
        onChange={(event) => { setPlaying(false); const next = Number(event.target.value); onChange(next >= last ? null : stops[next]); }}
        className="h-8 min-w-16 flex-1 cursor-pointer accent-signal"
      />
      <output className="w-20 shrink-0 text-right text-sm tabular-nums text-neutral panel:text-white/70">{cutoff ? day(cutoff) : "Hoje"}</output>
    </div>
  );
}
