import type { NeuralEdge } from "@/modules/agent-intelligence/types";
import { toScreen, type Camera, type Point, type Size } from "./map-camera";
import { MAP_GROUPS } from "./map-groups";
import { curveBetween, pointOn, type Curve, type MapLayout } from "./map-layout";
import { glowSprite, hubCurve } from "./map-renderer";

export type SignalRoute = { curve: Curve; color: string; weight: number; reverse: boolean };
type Signal = { route: SignalRoute; t: number; speed: number };

const SIGNALS = 16;
const TAIL = 4;

/**
 * Por onde os sinais correm. O peso vem do uso real, então a parte mais usada pisca mais.
 * O que o agente sabe e o jeito dele vão até o centro; o que ele faz sai do centro.
 */
export function signalRoutes(layout: MapLayout, edges: readonly NeuralEdge[]): SignalRoute[] {
  const { core } = layout;
  if (!core) return [];
  const usage = new Map<string, number>();
  for (const { categoryId, node } of layout.items) usage.set(categoryId, (usage.get(categoryId) ?? 0) + (node.usageCount ?? 0));
  const routes = layout.hubs.flatMap((hub): SignalRoute[] => {
    const curve = hubCurve(layout, hub, core);
    return curve ? [{ curve, color: MAP_GROUPS[hub.group].stage, weight: 1 + Math.log2(1 + (usage.get(hub.categoryId) ?? 0)), reverse: hub.group !== "action" }] : [];
  });
  for (const edge of edges) {
    const from = edge.kind === "hierarchy" ? undefined : layout.byId.get(edge.source);
    const to = layout.byId.get(edge.target);
    if (from && to) routes.push({ curve: curveBetween(layout.mode, from, to, core, true), color: MAP_GROUPS[from.group].stage, weight: 0.6, reverse: false });
  }
  return routes;
}

export function pickRoute(routes: readonly SignalRoute[], roll: number): SignalRoute {
  let left = roll * routes.reduce((sum, route) => sum + route.weight, 0);
  for (const route of routes) { left -= route.weight; if (left <= 0) return route; }
  return routes[routes.length - 1];
}

/** Os sinais têm uma camada própria: a rede embaixo não é redesenhada a cada quadro. */
export class SignalLayer {
  /** Com um item em foco, os sinais ficam ao fundo. */
  strength = 1;
  private routes: SignalRoute[] = [];
  private signals: Signal[] = [];
  private dirty: Point[] = [];

  constructor(private readonly ctx: CanvasRenderingContext2D) {}

  setRoutes(routes: SignalRoute[]) {
    const start = (): Signal => ({ route: pickRoute(routes, Math.random()), t: Math.random(), speed: 0.28 + Math.random() * 0.22 });
    this.routes = routes;
    this.signals = routes.length > 0 ? Array.from({ length: SIGNALS }, start) : [];
  }

  clear(size: Size, density: number) {
    this.ctx.setTransform(density, 0, 0, density, 0, 0);
    this.ctx.clearRect(0, 0, size.width, size.height);
    this.dirty = [];
  }

  step(seconds: number, camera: Camera, size: Size) {
    const { ctx } = this;
    const glow = Math.min(22, Math.max(12, 16 * camera.zoom));
    // Apaga só onde havia sinal. Limpar a tela toda 30 vezes por segundo custaria mais.
    for (const point of this.dirty) ctx.clearRect(point.x - glow, point.y - glow, glow * 2, glow * 2);
    this.dirty = [];
    for (const signal of this.signals) {
      signal.t += signal.speed * seconds;
      if (signal.t > 1.2) { signal.route = pickRoute(this.routes, Math.random()); signal.t = -Math.random() * 0.6; }
      for (let i = 0; i < TAIL; i++) {
        const t = signal.t - i * 0.025;
        if (t < 0 || t > 1) continue;
        const point = toScreen(camera, size, pointOn(signal.route.curve, signal.route.reverse ? 1 - t : t));
        if (point.x < 0 || point.y < 0 || point.x > size.width || point.y > size.height) continue;
        const width = glow * (1 - i * 0.2);
        ctx.globalAlpha = this.strength * (1 - i / TAIL) * Math.min(1, t * 6, (1 - t) * 6);
        ctx.drawImage(glowSprite(signal.route.color), point.x - width / 2, point.y - width / 2, width, width);
        if (i === 0) { ctx.fillStyle = "#f7f8fb"; ctx.beginPath(); ctx.arc(point.x, point.y, 1.6, 0, Math.PI * 2); ctx.fill(); }
        this.dirty.push(point);
      }
    }
    ctx.globalAlpha = 1;
  }
}
