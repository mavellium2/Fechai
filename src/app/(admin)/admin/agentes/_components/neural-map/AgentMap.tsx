"use client";

import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import {
  BookOpen, Bot, Building2, Cpu, Database, FileText, History, Lightbulb, MessageCircle, Plug, ShieldCheck, Target, Workflow, Wrench, type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { NEURAL_CATEGORY_BY_ID, type NeuralCategoryId, type NeuralEdge, type NeuralNode } from "@/modules/agent-intelligence/types";
import { entryCount, type GraphView } from "./graph-filter";
import type { Point } from "./map-camera";
import { MapEngine, type MapFrame } from "./map-engine";
import { GROUP_IDS, GROUP_OF, MAP_GROUPS, needsAttention, type MapGroupId } from "./map-groups";
import { layoutMap, type MapMode, type PlacedHub } from "./map-layout";
import { useMapGestures } from "./useMapGestures";

const ICONS: Record<NeuralCategoryId, LucideIcon> = {
  core: Cpu, personality: MessageCircle, objectives: Target, rules: ShieldCheck, knowledge: BookOpen, sources: FileText, memories: Database,
  learnings: Lightbulb, company_knowledge: Building2, integrations: Plug, relationships: Bot, evolution: History, tools: Wrench, flows: Workflow,
};
const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white";
/** Com itens mais juntos que isto na tela, o dedo não acerta um só: o toque aproxima da parte. */
const TOUCH_SPACING = 26;

export type AgentMapHandle = Pick<MapEngine, "fit" | "zoom" | "centerOn">;

type Props = {
  ref: Ref<AgentMapHandle>;
  /** Todos os itens. Voltar no tempo só esconde: ninguém muda de lugar. */
  nodes: readonly NeuralNode[];
  edges: readonly NeuralEdge[];
  view: GraphView;
  narrowed: boolean;
  mode: MapMode;
  full: boolean;
  signals: boolean;
  reducedMotion: boolean;
  selectedId: string | null;
  openCategory: NeuralCategoryId | null;
  onSelect: (nodeId: string) => void;
  onOpenCategory: (id: NeuralCategoryId) => void;
  onFrame: (frame: MapFrame) => void;
};

type Hovered = { node: NeuralNode; at: Point; low: boolean };

function HoverCard({ hovered: { node, at, low }, width }: { hovered: Hovered; width: number }) {
  const half = Math.min(140, width / 2 - 8);
  const group = MAP_GROUPS[GROUP_OF[node.categoryId]];
  return (
    <div
      className={cn("pointer-events-none absolute z-20 w-max -translate-x-1/2 rounded-control border px-3 py-2 text-xs shadow-lg panel:border-white/15 panel:bg-[#1c212c] panel:text-white", low && "-translate-y-full")}
      style={{ left: Math.min(width - half, Math.max(half, at.x)), top: at.y + (low ? -14 : 14), maxWidth: half * 2 }}
    >
      <p className="flex items-center gap-1.5 panel:text-white/65"><span aria-hidden className="h-2 w-2 rounded-full" style={{ backgroundColor: group.stage }} />{NEURAL_CATEGORY_BY_ID[node.categoryId].shortLabel}</p>
      <p className="mt-1 line-clamp-2 text-sm font-medium">{node.label}</p>
      {node.subtitle && <p className="mt-0.5 truncate panel:text-white/75">{node.subtitle}</p>}
      <p className="mt-1 panel:text-white/65">{needsAttention(node) ? "Precisa de atenção" : node.clonable ? "Pode ir em cópias" : "Fica nesta empresa"}</p>
    </div>
  );
}

function HubButton({ hub, mode, count, dim, active, register, onHover, onOpen, onZoom }: {
  hub: PlacedHub; mode: MapMode; count: number; dim: boolean; active: boolean;
  register: (id: string, element: HTMLElement | null) => void; onHover: (on: boolean) => void; onOpen: () => void; onZoom: () => void;
}) {
  const { shortLabel } = NEURAL_CATEGORY_BY_ID[hub.categoryId];
  const Icon = ICONS[hub.categoryId];
  const color = MAP_GROUPS[hub.group].stage;
  const inline = mode !== "rede";
  return (
    <button
      type="button" ref={(element) => { register(hub.id, element); return () => register(hub.id, null); }}
      aria-label={`${shortLabel}: ${count === 1 ? "1 item" : `${count} itens`}`} aria-pressed={active}
      onClick={onOpen} onDoubleClick={onZoom} onPointerEnter={() => onHover(true)} onPointerLeave={() => onHover(false)} onFocus={() => onHover(true)} onBlur={() => onHover(false)}
      className={cn("group absolute left-0 top-0 rounded-full will-change-transform", inline ? "-ml-[13px] -mt-[13px] h-[26px] w-[26px]" : "-ml-5 -mt-5 h-10 w-10", focusRing, dim && "opacity-40")}
    >
      <span
        className={"flex h-full w-full items-center justify-center rounded-full border-2 transition-[filter] group-hover:brightness-125"}
        style={{ borderColor: color, backgroundColor: active ? color : "#181d28", color: active ? "#10131b" : color }}
      >
        <Icon size={inline ? 14 : 18} aria-hidden />
      </span>
      <span
        className={cn("absolute flex gap-1.5 whitespace-nowrap text-[13px] leading-none", inline ? "left-[33px] top-1/2 -translate-y-1/2" : "left-1/2 -translate-x-1/2")}
        style={inline ? undefined : { top: "var(--drop)" }}
      >
        <span className="font-medium group-hover:underline panel:text-white">{shortLabel}</span>
        <span className="font-mono tabular-nums panel:text-white/65">{count.toLocaleString("pt-BR")}</span>
      </span>
    </button>
  );
}

function useMapLayout(nodes: readonly NeuralNode[], mode: MapMode, size: { width: number; height: number } | null) {
  const portrait = size !== null && size.width < 640;
  // Arredondado: mudar a janela alguns pixels não remonta a rede.
  const aspect = size && !portrait ? Math.round((size.width / Math.max(1, size.height - 80)) * 4) / 4 : 1.5;
  const layout = useMemo(() => layoutMap(nodes, mode, portrait, aspect), [nodes, mode, portrait, aspect]);
  const composition = useMemo(() => {
    const totals = Object.fromEntries(GROUP_IDS.map((id) => [id, 0])) as Record<MapGroupId, number>;
    for (const hub of layout.hubs) totals[hub.group] += hub.node.totalChildren ?? 0;
    return totals;
  }, [layout]);
  return { layout, composition };
}

/**
 * O agente como uma rede. A cor é o papel, o tamanho é o uso e o brilho marca o que já foi usado.
 * O desenho fica em canvas; as partes são botões de verdade. A lista ao lado traz os mesmos itens para o teclado e o leitor de tela.
 */
export function AgentMap({ ref, nodes, edges, view, narrowed, mode, full, signals, reducedMotion, selectedId, openCategory, onSelect, onOpenCategory, onFrame }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const base = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const engine = useRef<MapEngine | null>(null);
  const labels = useRef(new Map<string, HTMLElement>());
  const notify = useRef(onFrame);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [hovered, setHovered] = useState<Hovered | null>(null);
  const { layout, composition } = useMapLayout(nodes, mode, size);
  const visible = useMemo(() => new Set(view.nodes.map((node) => node.id)), [view.nodes]);
  const counts = useMemo(() => new Map(view.entries.map((entry) => [entry.category.id, entryCount(entry, narrowed)])), [view.entries, narrowed]);

  useEffect(() => { notify.current = onFrame; }, [onFrame]);

  useEffect(() => {
    if (!box.current || !base.current || !overlay.current) return;
    const current = new MapEngine(base.current, overlay.current, {
      reducedMotion,
      onFrame: (frame) => {
        const { camera, sprites, size: area } = frame;
        // Os nomes acompanham o zoom até um limite: longe continuam legíveis, perto não viram cartazes.
        for (const [id, element] of labels.current) {
          const at = sprites.get(id);
          if (!at) continue;
          const scale = Math.max(at.placed.kind === "core" ? 0.45 : frame.layout.mode === "rede" ? 0.85 : 0.8, Math.min(1.5, camera.zoom));
          if (at.placed.kind === "category") element.style.setProperty("--drop", `${20 + ((at.placed as PlacedHub).reach * camera.zoom + 7) / scale}px`);
          element.style.transform = `translate(${(at.x - camera.x) * camera.zoom + area.width / 2}px, ${(at.y - camera.y) * camera.zoom + area.height / 2}px) scale(${scale})`;
        }
        notify.current(frame);
      },
    });
    engine.current = current;
    const resize = new ResizeObserver(([entry]) => {
      const next = { width: Math.round(entry.contentRect.width), height: Math.round(entry.contentRect.height) };
      if (next.width === 0 || next.height === 0) return;
      current.resize(next);
      setSize(next);
    });
    resize.observe(box.current);
    const sight = new IntersectionObserver(([entry]) => current.setInView(entry.isIntersecting));
    sight.observe(box.current);
    return () => { resize.disconnect(); sight.disconnect(); current.destroy(); engine.current = null; };
  }, [reducedMotion]);

  // A posição depende da largura: antes da primeira medida não há o que desenhar.
  const measured = size !== null;
  useEffect(() => {
    if (measured) engine.current?.setData({ layout, edges, composition, visible, matched: view.matchedIds, selectedId });
  }, [measured, reducedMotion, layout, edges, composition, visible, view.matchedIds, selectedId]);
  useEffect(() => { engine.current?.setSignals(signals && !reducedMotion); }, [signals, reducedMotion]);

  useImperativeHandle(ref, () => ({
    fit: () => engine.current?.fit(),
    zoom: (...args) => engine.current?.zoom(...args),
    centerOn: (point) => engine.current?.centerOn(point),
  }), []);

  function hover(id: string | null) {
    engine.current?.setHovered(id);
    const node = id ? layout.byId.get(id)?.node : undefined;
    const at = id ? engine.current?.screenOf(id) : null;
    setHovered((previous) => (node?.kind === "item" && at && size ? (previous?.node.id === node.id ? previous : { node, at, low: at.y > size.height - 130 }) : null));
  }
  function pick(id: string, touch: boolean) {
    const placed = layout.byId.get(id);
    const [a, b] = [engine.current?.screenOf(id), placed && engine.current?.screenOf(`cat:${placed.categoryId}`)];
    // A distância do item até o centro da parte, na tela e no desenho, dá o zoom de agora.
    const hub = placed && layout.byId.get(`cat:${placed.categoryId}`);
    const zoom = a && b && placed && hub ? Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, Math.hypot(placed.x - hub.x, placed.y - hub.y)) : 1;
    if (touch && placed && zoom * 17 < TOUCH_SPACING) { onOpenCategory(placed.categoryId); engine.current?.zoomTo(`cat:${placed.categoryId}`); return; }
    onSelect(id);
  }
  const { dragging, wheelHint, handlers } = useMapGestures({ box, engine, full, onHover: hover, onPick: pick });

  function register(id: string, element: HTMLElement | null) {
    if (element) labels.current.set(id, element); else labels.current.delete(id);
  }

  const { core } = layout;
  return (
    <div
      ref={box} role="group" tabIndex={0} aria-label="Mapa do agente. Setas movem, mais e menos mudam o zoom e zero enquadra." {...handlers}
      className={cn("absolute inset-0 select-none overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/60", dragging ? "cursor-grabbing" : hovered ? "cursor-pointer" : "cursor-grab")}
      style={{ touchAction: full ? "none" : "pan-y" }}
    >
      <canvas ref={base} aria-hidden className="absolute inset-0 h-full w-full" />
      <canvas ref={overlay} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />
      {measured && layout.hubs.map((hub) => (
        <HubButton
          key={hub.id} hub={hub} mode={mode} count={counts.get(hub.categoryId) ?? 0} active={openCategory === hub.categoryId && !selectedId}
          dim={Boolean(view.matchedIds) && !view.matchedIds?.has(hub.id)} register={register} onHover={(on) => hover(on ? hub.id : null)}
          onOpen={() => onOpenCategory(hub.categoryId)} onZoom={() => engine.current?.zoomTo(hub.id)}
        />
      ))}
      {measured && core && (
        <button
          type="button" ref={(element) => { register(core.id, element); return () => register(core.id, null); }} onClick={() => onSelect(core.id)} aria-label={`Ver as instruções de ${core.node.label}`}
          className={cn("absolute left-0 top-0 -ml-[54px] -mt-[54px] flex h-[108px] w-[108px] flex-col items-center justify-center gap-1 rounded-full bg-iris px-3 will-change-transform hover:bg-[#5f51f5] panel:text-white", focusRing)}
        >
          <Bot size={22} aria-hidden />
          <span className="max-w-full truncate text-sm font-semibold">{core.node.label.split(/\s+/)[0]}</span>
        </button>
      )}
      {hovered && size && !dragging && <HoverCard hovered={hovered} width={size.width} />}
      {wheelHint && <p className="pointer-events-none absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 rounded-control px-4 py-2 text-sm shadow-lg panel:bg-[#1c212c] panel:text-white">Segure Ctrl e role para aproximar</p>}
    </div>
  );
}
