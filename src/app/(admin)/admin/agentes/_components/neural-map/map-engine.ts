import type { NeuralEdge } from "@/modules/agent-intelligence/types";
import { clampCamera, fitCamera, toScreen, toWorld, zoomAt, type Camera, type Point, type Size } from "./map-camera";
import type { MapGroupId } from "./map-groups";
import { nearestItem, type MapLayout, type PlacedNode } from "./map-layout";
import { drawScene, type Sprite } from "./map-renderer";
import { SignalLayer, signalRoutes } from "./map-signals";

export type MapFrame = { camera: Camera; size: Size; sprites: Map<string, Sprite>; layout: MapLayout; zoomPercent: number };
type Data = {
  layout: MapLayout; edges: readonly NeuralEdge[]; composition: Record<MapGroupId, number>;
  visible: ReadonlySet<string>; matched: ReadonlySet<string> | null; selectedId: string | null;
};

const MOVE_MS = 650;
const CAMERA_MS = 420;
const SIGNAL_FRAME_MS = 1000 / 30;
const ease = (t: number) => 1 - (1 - t) ** 3;
const mix = (from: number, to: number, t: number) => from + (to - from) * t;

/** Item aberto, o que se liga a ele, a parte e o agente. */
function focusOf(data: Data): Set<string> | null {
  const { selectedId, layout, edges } = data;
  const selected = selectedId ? layout.byId.get(selectedId) : undefined;
  if (!selected || selected.kind !== "item") return null;
  const focus = new Set([selected.id, `cat:${selected.categoryId}`, ...(layout.core ? [layout.core.id] : [])]);
  for (const edge of edges) {
    if (edge.kind === "hierarchy") continue;
    if (edge.source === selected.id) focus.add(edge.target);
    if (edge.target === selected.id) focus.add(edge.source);
  }
  return focus;
}

/**
 * Desenha o mapa fora do React. Só trabalha quando algo muda; depois disso, quem se move são os sinais,
 * em uma camada separada, e apenas enquanto o mapa está à vista.
 */
export class MapEngine {
  private size: Size = { width: 0, height: 0 };
  private density = 1;
  private data: Data | null = null;
  private focus: Set<string> | null = null;
  private sprites = new Map<string, Sprite>();
  private origins = new Map<string, Point & { alpha: number }>();
  private hoveredId: string | null = null;
  private camera: Camera = { x: 0, y: 0, zoom: 1 };
  private flight: { from: Camera; to: Camera; start: number } | null = null;
  private moveStart = -Infinity;
  /** Só recomeça na troca de visão: com o tempo andando, as linhas não podem piscar a cada passo. */
  private revealStart = -Infinity;
  private frame = 0;
  private signalFrame = 0;
  private lastSignal = 0;
  /** Enquanto a pessoa não mexe, o mapa se enquadra sozinho. */
  private following = true;
  private signalsOn = false;
  private inView = true;
  private readonly signals: SignalLayer | null;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly font: string;

  constructor(private readonly base: HTMLCanvasElement, private readonly overlay: HTMLCanvasElement, private readonly options: { reducedMotion: boolean; onFrame: (frame: MapFrame) => void }) {
    this.ctx = base.getContext("2d");
    const over = overlay.getContext("2d");
    this.signals = over && new SignalLayer(over);
    this.font = getComputedStyle(base).fontFamily || "sans-serif";
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    cancelAnimationFrame(this.signalFrame);
  }

  resize(size: Size) {
    if (size.width === this.size.width && size.height === this.size.height) return;
    this.size = size;
    // Acima de 2 a diferença não aparece e o custo dobra.
    this.density = Math.min(2, window.devicePixelRatio || 1);
    for (const canvas of [this.base, this.overlay]) {
      canvas.width = Math.round(size.width * this.density);
      canvas.height = Math.round(size.height * this.density);
    }
    if (this.following && this.data) { this.camera = this.fitted(); this.flight = null; }
    this.redraw();
  }

  setData(data: Data) {
    const previous = this.data;
    const moved = previous?.layout !== data.layout;
    this.data = data;
    this.focus = focusOf(data);
    if (this.signals) this.signals.strength = this.focus ? 0.3 : 1;
    this.origins = new Map([...this.sprites].map(([id, { x, y, alpha }]) => [id, { x, y, alpha }]));
    this.moveStart = previous && !this.options.reducedMotion ? performance.now() : -Infinity;
    if (moved) {
      const changedMode = previous?.layout.mode !== data.layout.mode;
      if (changedMode) { this.following = true; this.revealStart = this.moveStart; }
      if (this.following && this.size.width > 0) this.flyTo(this.fitted(), !previous);
      this.signals?.setRoutes(signalRoutes(data.layout, data.edges));
    }
    if (data.selectedId && data.selectedId !== previous?.selectedId) this.reveal(data.selectedId);
    this.redraw();
  }

  setHovered(id: string | null) {
    if (id === this.hoveredId) return;
    this.hoveredId = id;
    this.redraw();
  }

  setSignals(on: boolean) { this.signalsOn = on; this.runSignals(); }
  setInView(inView: boolean) { this.inView = inView; this.runSignals(); }

  fit() { this.following = true; this.flyTo(this.fitted()); }

  zoom(factor: number, at: Point = { x: this.size.width / 2, y: this.size.height / 2 }, animated = false) {
    if (!this.data) return;
    this.following = false;
    const next = this.clamped(zoomAt(this.flight?.to ?? this.camera, this.size, at, factor, this.fitted()));
    if (animated) this.flyTo(next);
    else { this.flight = null; this.camera = next; this.redraw(); }
  }

  pan(dx: number, dy: number) {
    this.following = false;
    this.flight = null;
    this.camera = this.clamped({ ...this.camera, x: this.camera.x - dx / this.camera.zoom, y: this.camera.y - dy / this.camera.zoom });
    this.redraw();
  }

  centerOn(point: Point) {
    this.following = false;
    this.flight = null;
    this.camera = this.clamped({ ...this.camera, ...point });
    this.redraw();
  }

  /** Aproxima da parte até os nomes dos itens aparecerem. */
  zoomTo(id: string) {
    const target = this.data?.layout.byId.get(id);
    if (!target) return;
    this.following = false;
    this.flyTo({ x: target.x, y: target.y, zoom: Math.max(this.camera.zoom, 2) });
  }

  hit(at: Point, reach: number): PlacedNode | null {
    if (!this.data) return null;
    const { layout, visible } = this.data;
    return nearestItem(layout, toWorld(this.camera, this.size, at), reach / this.camera.zoom, (id) => visible.has(id));
  }

  screenOf(id: string): Point | null {
    const at = this.sprites.get(id);
    return at ? toScreen(this.camera, this.size, at) : null;
  }

  private fitted(): Camera { return fitCamera(this.data!.layout.bounds, this.size); }
  private clamped(camera: Camera): Camera { return clampCamera(camera, this.data!.layout.bounds); }

  /** Item escolhido na lista pode estar fora da tela: a câmera vai até ele. */
  private reveal(id: string) {
    const target = this.data?.layout.byId.get(id);
    if (!target || this.size.width === 0) return;
    const at = toScreen(this.camera, this.size, target);
    const margin = 40;
    if (at.x > margin && at.y > margin && at.x < this.size.width - margin && at.y < this.size.height - margin) return;
    this.following = false;
    this.flyTo({ ...this.camera, x: target.x, y: target.y });
  }

  private flyTo(to: Camera, now = this.options.reducedMotion) {
    if (now) { this.camera = to; this.flight = null; } else this.flight = { from: this.camera, to, start: performance.now() };
    this.redraw();
  }

  private redraw() {
    if (!this.frame) this.frame = requestAnimationFrame((time) => { this.frame = 0; this.draw(time); });
  }

  /** Leva cada nó da posição de antes até a de agora. */
  private advance(time: number): number {
    const { layout, visible, matched } = this.data!;
    const t = ease(Math.min(1, Math.max(0, (time - this.moveStart) / MOVE_MS)));
    const sprites = new Map<string, Sprite>();
    for (const placed of layout.byId.values()) {
      const alpha = !visible.has(placed.id) ? 0 : matched && !matched.has(placed.id) ? 0.18 : 1;
      const from = this.origins.get(placed.id) ?? { x: layout.core?.x ?? placed.x, y: layout.core?.y ?? placed.y, alpha: 0 };
      sprites.set(placed.id, { placed, x: mix(from.x, placed.x, t), y: mix(from.y, placed.y, t), alpha: mix(from.alpha, alpha, t) });
    }
    this.sprites = sprites;
    return t;
  }

  private draw(time: number) {
    const { ctx, data, size } = this;
    if (!ctx || !data || size.width === 0) return;
    if (this.flight) {
      const { from, to, start } = this.flight;
      const t = ease(Math.min(1, Math.max(0, (time - start) / CAMERA_MS)));
      this.camera = { x: mix(from.x, to.x, t), y: mix(from.y, to.y, t), zoom: mix(from.zoom, to.zoom, t) };
      if (t >= 1) this.flight = null;
    }
    const progress = this.advance(time);
    drawScene(ctx, {
      layout: data.layout, sprites: this.sprites, edges: data.edges, camera: this.camera, size, composition: data.composition,
      reveal: ease(Math.min(1, Math.max(0, (time - this.revealStart) / MOVE_MS))), hoveredId: this.hoveredId, selectedId: data.selectedId, focus: this.focus, font: this.font,
    }, this.density);
    this.signals?.clear(size, this.density);
    this.options.onFrame({ camera: this.camera, size, sprites: this.sprites, layout: data.layout, zoomPercent: Math.round((this.camera.zoom / this.fitted().zoom) * 100) });
    if (progress < 1 || this.flight) this.redraw();
    else this.runSignals();
  }

  private runSignals() {
    const go = this.signalsOn && this.inView && this.size.width > 0 && this.data !== null;
    if (!go) {
      cancelAnimationFrame(this.signalFrame);
      this.signalFrame = 0;
      this.signals?.clear(this.size, this.density);
      return;
    }
    if (this.signalFrame) return;
    const tick = (time: number) => {
      this.signalFrame = requestAnimationFrame(tick);
      const elapsed = time - this.lastSignal;
      if (elapsed < SIGNAL_FRAME_MS - 2) return;
      this.lastSignal = time;
      // Durante a troca de visão os fios ainda estão se movendo.
      if (this.frame && time - this.revealStart < MOVE_MS) return;
      this.signals?.step(Math.min(0.1, elapsed / 1000), this.camera, this.size);
    };
    this.signalFrame = requestAnimationFrame(tick);
  }
}
