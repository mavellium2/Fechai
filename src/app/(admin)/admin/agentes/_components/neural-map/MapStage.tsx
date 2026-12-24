"use client";

import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { Activity, CalendarRange, List, LocateFixed, Maximize, Minimize, Minus, Network, Plus, Waypoints, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { AgentMap, type AgentMapHandle } from "./AgentMap";
import { MapMinimap, type MinimapHandle } from "./MapMinimap";
import type { MapFrame } from "./map-engine";
import { GROUP_IDS, MAP_GROUPS } from "./map-groups";
import type { MapMode } from "./map-layout";
import { TechPanel, TechStrip, techFacts } from "./TechSheet";
import { TimeScrubber } from "./TimeScrubber";
import type { AgentMapState } from "./useAgentMap";

const MODES: { id: MapMode; label: string; icon: LucideIcon }[] = [
  { id: "rede", label: "Rede", icon: Network },
  { id: "arquitetura", label: "Arquitetura", icon: Waypoints },
  { id: "tempo", label: "Tempo", icon: CalendarRange },
];
const ring = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white";
const floating = "rounded-control border shadow-lg panel:border-white/15 panel:bg-[#161a24]/95";

/** Em pé, cada visão pede uma altura: descer a página é percorrer o desenho. */
const STAGE_HEIGHT: Record<MapMode, string> = { rede: "h-[50rem] min-[960px]:h-[42rem]", arquitetura: "h-[62rem] min-[960px]:h-[42rem]", tempo: "h-[54rem] min-[960px]:h-[42rem]" };

function StageButton({ label, icon: Icon, pressed, onClick, className }: { label: string; icon: LucideIcon; pressed?: boolean; onClick: () => void; className?: string }) {
  return (
    <button
      type="button" aria-label={label} title={label} aria-pressed={pressed} onClick={onClick}
      className={cn("flex h-9 w-9 items-center justify-center rounded-control transition-colors panel:text-white/75 panel:hover:bg-white/10 panel:hover:text-white", ring, pressed && "panel:bg-white/15 panel:text-white", className)}
    ><Icon size={16} aria-hidden /></button>
  );
}

function ModePicker({ mode, onChange }: { mode: MapMode; onChange: (mode: MapMode) => void }) {
  return (
    <div role="group" aria-label="Visão do mapa" className={cn("flex gap-0.5 p-0.5", floating)}>
      {MODES.map(({ id, label, icon: Icon }) => (
        <button
          key={id} type="button" aria-pressed={mode === id} aria-label={label} onClick={() => onChange(id)}
          className={cn("inline-flex h-8 items-center gap-2 rounded-control px-2.5 text-xs font-medium transition-colors", ring, mode === id ? "panel:bg-white/15 panel:text-white" : "panel:text-white/70 panel:hover:text-white")}
        ><Icon size={14} aria-hidden /><span className={cn(mode !== id && "@max-xl:hidden")}>{label}</span></button>
      ))}
    </div>
  );
}

function Legend() {
  const dot = "h-2.5 w-2.5 shrink-0 rounded-full";
  return (
    <ul aria-label="Legenda" className="flex max-w-full gap-x-4 gap-y-1.5 overflow-x-auto whitespace-nowrap text-xs [scrollbar-width:none] sm:flex-wrap panel:text-white/75">
      {GROUP_IDS.map((id) => <li key={id} className="flex items-center gap-1.5"><span aria-hidden className={dot} style={{ backgroundColor: MAP_GROUPS[id].stage }} />{MAP_GROUPS[id].label}</li>)}
      <li className="flex items-center gap-1.5"><span aria-hidden className={cn(dot, "panel:bg-white/80")} />Pode ir em cópias</li>
      <li className="flex items-center gap-1.5"><span aria-hidden className={cn(dot, "border-[1.5px] panel:border-white/80")} />Fica nesta empresa</li>
      <li className="flex items-center gap-1.5"><span aria-hidden className={cn(dot, "border-[1.5px] border-signal")} />Atenção</li>
    </ul>
  );
}

type Props = {
  map: AgentMapState; reducedMotion: boolean; full: boolean; listOpen: boolean;
  onToggleFull: () => void; onToggleList: () => void; onSelect: (id: string) => void; children?: ReactNode;
};

/** O palco do mapa: ficha técnica em cima, controles sobre o desenho e a linha do tempo embaixo. É escuro nos dois temas. */
export function MapStage({ map, reducedMotion, full, listOpen, onToggleFull, onToggleList, onSelect }: Props) {
  const { graph, view, filters, setFilters, select, openCategory, setOpenCategory } = map;
  const [mode, setMode] = useState<MapMode>("rede");
  const [signals, setSignals] = useState(true);
  const [sheet, setSheet] = useState(false);
  const [minimap, setMinimap] = useState(false);
  const handle = useRef<AgentMapHandle>(null);
  const mini = useRef<MinimapHandle>(null);
  const zoomText = useRef<HTMLOutputElement>(null);
  const facts = useMemo(() => techFacts(graph), [graph]);
  const setCutoff = useCallback((cutoff: string | null) => setFilters((prev) => ({ ...prev, cutoff })), [setFilters]);

  // Muda a cada quadro enquanto a pessoa aproxima: escreve direto, sem refazer a tela.
  const onFrame = useCallback((frame: MapFrame) => {
    if (zoomText.current) zoomText.current.textContent = `${frame.zoomPercent}%`;
    setMinimap(frame.zoomPercent > 110 && frame.size.width >= 480);
    mini.current?.draw(frame);
  }, []);

  return (
    <section data-surface="dark" aria-label="Mapa do agente" className={cn("flex min-h-0 min-w-0 flex-col overflow-hidden bg-[#10131b]", full ? "h-full" : cn("rounded-surface lg:h-auto", STAGE_HEIGHT[mode]))}>
      <TechStrip facts={facts} enabled={graph.agent.enabled} open={sheet} onToggle={() => setSheet(!sheet)} />
      <div className="@container relative min-h-0 flex-1">
        <AgentMap
          ref={handle} nodes={graph.nodes} edges={view.edges} view={view} narrowed={map.narrowed} mode={mode} full={full}
          signals={signals && graph.agent.enabled} reducedMotion={reducedMotion} selectedId={map.selected?.id ?? null} openCategory={openCategory}
          onSelect={onSelect} onOpenCategory={(id) => { select(null); setOpenCategory(id); }} onFrame={onFrame}
        />
        <div className="absolute left-3 top-3 z-10"><ModePicker mode={mode} onChange={setMode} /></div>
        <div className={cn("absolute right-3 top-3 z-10 flex gap-0.5 p-0.5", floating)}>
          {!reducedMotion && graph.agent.enabled && <StageButton label={signals ? "Pausar os sinais" : "Mostrar os sinais"} icon={Activity} pressed={signals} onClick={() => setSignals(!signals)} />}
          <div className="flex items-center gap-0.5 @max-sm:hidden">
            <StageButton label="Afastar" icon={Minus} onClick={() => handle.current?.zoom(1 / 1.4, undefined, true)} />
            <output ref={zoomText} aria-label="Zoom" className="w-11 text-center font-mono text-xs tabular-nums panel:text-white/75">100%</output>
            <StageButton label="Aproximar" icon={Plus} onClick={() => handle.current?.zoom(1.4, undefined, true)} />
          </div>
          <StageButton label="Enquadrar tudo" icon={LocateFixed} onClick={() => handle.current?.fit()} />
          {full && <StageButton label={listOpen ? "Esconder a lista" : "Mostrar a lista"} icon={List} pressed={listOpen} onClick={onToggleList} />}
          <StageButton label={full ? "Sair da tela cheia" : "Tela cheia"} icon={full ? Minimize : Maximize} onClick={onToggleFull} />
        </div>
        <div className="absolute bottom-3 right-3 z-10"><MapMinimap ref={mini} shown={minimap} onMove={(point) => handle.current?.centerOn(point)} /></div>
        {sheet && <TechPanel facts={facts} onClose={() => setSheet(false)} />}
      </div>
      <footer className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-2 border-t px-4 py-3 panel:border-white/10">
        <Legend />
        <TimeScrubber nodes={graph.nodes} cutoff={filters.cutoff} onChange={setCutoff} reducedMotion={reducedMotion} />
      </footer>
    </section>
  );
}
