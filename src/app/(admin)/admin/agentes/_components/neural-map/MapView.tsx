"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { MapExplorer } from "./MapExplorer";
import { MapStage } from "./MapStage";
import { NodeInspectorPanel } from "./NodeInspectorPanel";
import type { AgentMapState } from "./useAgentMap";
import { useFullScreen } from "./useFullScreen";

const NARROW = "(max-width: 1023px)";

/** Mapa e lista mostram os mesmos itens. O detalhe abre no lugar da lista e volta para ela. */
export function MapView({ map, reducedMotion }: { map: AgentMapState; reducedMotion: boolean }) {
  const { selected, select, openCategory } = map;
  const side = useRef<HTMLDivElement>(null);
  const { full, enter, exit } = useFullScreen();
  const [listOpen, setListOpen] = useState(true);
  const selectedId = selected?.id ?? null;

  useEffect(() => {
    if (!selectedId && !full) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (selectedId) select(null); else exit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId, select, full, exit]);

  // No celular a lista e o detalhe ficam abaixo do mapa: o toque precisa levar até eles.
  const target = selectedId ?? openCategory;
  useEffect(() => {
    if (target && !full && window.matchMedia(NARROW).matches) side.current?.scrollIntoView({ block: "start", behavior: reducedMotion ? "auto" : "smooth" });
  }, [target, full, reducedMotion]);

  const open = useCallback((id: string) => { setListOpen(true); select(id); }, [select]);
  function toggleFull() {
    if (full) { exit(); return; }
    // Na tela pequena o mapa entra sozinho; a lista aparece quando alguém escolhe um item.
    setListOpen(!window.matchMedia(NARROW).matches);
    enter();
  }

  const showSide = !full || listOpen;
  return (
    <div className={cn("grid", full
      ? cn("fixed inset-0 z-50 bg-paper panel:bg-overlay", showSide && "grid-rows-[minmax(0,1fr)_45dvh] lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-1")
      : "gap-4 lg:h-[calc(100dvh-19.5rem)] lg:min-h-[36rem] lg:grid-cols-[minmax(0,1fr)_21rem] 2xl:grid-cols-[minmax(0,1fr)_24rem]")}
    >
      <MapStage map={map} reducedMotion={reducedMotion} full={full} listOpen={listOpen} onToggleFull={toggleFull} onToggleList={() => setListOpen(!listOpen)} onSelect={open} />
      <div ref={side} className={cn("min-h-0 min-w-0 scroll-mt-4", !showSide && "hidden", full && "p-3")}>
        <div className={cn("h-full", selected && "hidden")}><MapExplorer map={map} /></div>
        {selected && <NodeInspectorPanel key={selected.id} map={map} node={selected} />}
      </div>
    </div>
  );
}
