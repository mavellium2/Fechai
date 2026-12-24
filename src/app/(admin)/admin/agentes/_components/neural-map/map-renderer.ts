import type { NeuralEdge } from "@/modules/agent-intelligence/types";
import { toScreen, type Camera, type Point, type Size } from "./map-camera";
import { GROUP_IDS, MAP_GROUPS, needsAttention, type MapGroupId } from "./map-groups";
import { curveBetween, hubAnchor, type Curve, type MapLayout, type PlacedNode } from "./map-layout";

/** Um nó como está na tela agora: ele caminha até a posição final quando a visão muda. */
export type Sprite = Point & { placed: PlacedNode; alpha: number };

export type Scene = {
  layout: MapLayout;
  sprites: Map<string, Sprite>;
  edges: readonly NeuralEdge[];
  camera: Camera;
  size: Size;
  /** Total de itens por papel, para o anel em volta do agente. */
  composition: Record<MapGroupId, number>;
  /** Blocos, legendas e linhas entram aos poucos na troca de visão. */
  reveal: number;
  hoveredId: string | null;
  selectedId: string | null;
  /** Com item aberto, só ele e o que tem relação com ele ficam acesos. */
  focus: ReadonlySet<string> | null;
  font: string;
};

const LINE = "#aeb6c6";
const TEXT = "#f7f8fb";
const ALERT = "#ff6b4a";
/** A partir deste zoom os nomes dos itens cabem. */
const NAMES_FROM = 1.35;

const glows = new Map<string, HTMLCanvasElement>();

/** Brilho pronto por cor: desenhar uma imagem custa bem menos que um degradê por ponto. */
export function glowSprite(color: string): HTMLCanvasElement {
  const ready = glows.get(color);
  if (ready) return ready;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, color);
    gradient.addColorStop(0.25, `${color}88`);
    gradient.addColorStop(1, `${color}00`);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);
  }
  glows.set(color, canvas);
  return canvas;
}

function trace(ctx: CanvasRenderingContext2D, { from, a, b, to }: Curve) {
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.bezierCurveTo(a.x, a.y, b.x, b.y, to.x, to.y);
  ctx.stroke();
}

function drawGrid(ctx: CanvasRenderingContext2D, camera: Camera, size: Size) {
  let step = 32 * camera.zoom;
  while (step < 24) step *= 2;
  const origin = toScreen(camera, size, { x: 0, y: 0 });
  ctx.fillStyle = "rgba(174, 182, 198, 0.13)";
  for (let x = ((origin.x % step) + step) % step; x < size.width; x += step) {
    for (let y = ((origin.y % step) + step) % step; y < size.height; y += step) ctx.fillRect(x, y, 1.25, 1.25);
  }
}

function drawFrame(ctx: CanvasRenderingContext2D, { layout, reveal, font, camera }: Scene) {
  ctx.globalAlpha = reveal;
  for (const panel of layout.panels) {
    ctx.beginPath();
    ctx.roundRect(panel.x, panel.y, panel.width, panel.height, 12);
    ctx.fillStyle = "#171b26";
    ctx.fill();
    ctx.strokeStyle = `${MAP_GROUPS[panel.group].stage}66`;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(174, 182, 198, 0.16)";
  ctx.lineWidth = 1 / camera.zoom;
  for (const { from, to } of layout.lines) { ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y); ctx.stroke(); }
  const text = Math.max(13, 11 / camera.zoom);
  ctx.font = `500 ${text}px ${font}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(247, 248, 251, 0.72)";
  for (const caption of layout.captions) ctx.fillText(caption.text, caption.x, caption.y);
  ctx.globalAlpha = 1;
}

/** Fio do agente até a parte. Na arquitetura, o que é do próprio modelo está na coluna dele e não precisa de fio. */
export function hubCurve(layout: MapLayout, hub: Point, core: Point): Curve | null {
  if (layout.mode === "arquitetura" && hubAnchor(layout.mode, hub, core) === hub) return null;
  // Com o agente em cima das faixas, os fios passariam por cima dos nomes.
  if (layout.mode === "tempo" && core.x > hub.x) return null;
  return curveBetween(layout.mode, core, hubAnchor(layout.mode, hub, core), core, false);
}

function drawWires(ctx: CanvasRenderingContext2D, scene: Scene) {
  const { layout, sprites, focus, camera, reveal } = scene;
  const core = layout.core && sprites.get(layout.core.id);
  for (const hub of layout.hubs) {
    const at = sprites.get(hub.id);
    if (!at) continue;
    const color = MAP_GROUPS[hub.group].stage;
    const lit = scene.hoveredId === hub.id || (focus ? focus.has(hub.id) : false);
    if (core) {
      ctx.strokeStyle = color;
      ctx.lineWidth = lit ? 2.5 : 1.5;
      ctx.globalAlpha = lit ? 0.95 : focus ? 0.14 : 0.42;
      const curve = hubCurve(layout, at, core);
      if (curve) trace(ctx, curve);
    }
  }
  if (layout.mode === "rede") {
    // Dendritos: do centro do grupo até cada item.
    ctx.lineWidth = Math.max(0.6, 0.8 / camera.zoom);
    for (const item of layout.items) {
      const at = sprites.get(item.id);
      const hub = sprites.get(`cat:${item.categoryId}`);
      if (!at || !hub || at.alpha < 0.05) continue;
      ctx.strokeStyle = MAP_GROUPS[item.group].stage;
      ctx.globalAlpha = at.alpha * reveal * (scene.hoveredId === hub.placed.id || scene.hoveredId === item.id ? 0.8 : focus && !focus.has(item.id) ? 0.06 : 0.24);
      ctx.beginPath(); ctx.moveTo(hub.x, hub.y); ctx.lineTo(at.x, at.y); ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

/** Relações reais entre itens: qual habilidade usa qual agenda, qual dúvida virou documento. */
function drawLinks(ctx: CanvasRenderingContext2D, scene: Scene) {
  const { layout, sprites, edges, font, camera, focus } = scene;
  const core = (layout.core && sprites.get(layout.core.id)) ?? null;
  const labels: { text: string; at: Point }[] = [];
  for (const edge of edges) {
    if (edge.kind === "hierarchy") continue;
    const from = sprites.get(edge.source);
    const to = sprites.get(edge.target);
    if (!from || !to) continue;
    const mine = (id: string | null) => id !== null && (edge.source === id || edge.target === id);
    const lit = mine(scene.selectedId) || mine(scene.hoveredId);
    const curve = curveBetween(layout.mode, from, to, core, true);
    ctx.strokeStyle = lit ? TEXT : LINE;
    ctx.lineWidth = lit ? 1.75 : 1;
    ctx.setLineDash(lit ? [] : [3, 5]);
    ctx.globalAlpha = Math.min(from.alpha, to.alpha) * (lit ? 0.95 : focus ? 0.05 : 0.3);
    trace(ctx, curve);
    if (lit && edge.label) labels.push({ text: edge.label, at: { x: (curve.from.x + 3 * curve.a.x + 3 * curve.b.x + curve.to.x) / 8, y: (curve.from.y + 3 * curve.a.y + 3 * curve.b.y + curve.to.y) / 8 } });
  }
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  const text = 11 / Math.max(0.8, camera.zoom);
  ctx.font = `500 ${text}px ${font}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const { text: label, at } of labels.slice(0, 6)) {
    const width = ctx.measureText(label).width + text;
    ctx.fillStyle = "#1c212c";
    ctx.beginPath(); ctx.roundRect(at.x - width / 2, at.y - text, width, text * 2, text); ctx.fill();
    ctx.fillStyle = TEXT;
    ctx.fillText(label, at.x, at.y);
  }
}

function drawCore(ctx: CanvasRenderingContext2D, { layout, sprites, composition }: Scene) {
  const core = layout.core && sprites.get(layout.core.id);
  if (!core) return;
  const radius = core.placed.r + 9;
  const total = GROUP_IDS.reduce((sum, id) => sum + Math.sqrt(composition[id]), 0) || 1;
  const gap = 0.07;
  let angle = -Math.PI / 2;
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  for (const id of GROUP_IDS) {
    const sweep = (Math.sqrt(composition[id]) / total) * Math.PI * 2;
    if (sweep > gap * 1.5) {
      ctx.strokeStyle = MAP_GROUPS[id].stage;
      ctx.beginPath(); ctx.arc(core.x, core.y, radius, angle + gap, angle + sweep - gap); ctx.stroke();
    }
    angle += sweep;
  }
  ctx.lineCap = "butt";
}

/** Anel branco no item escolhido ou sob o cursor; anel laranja no que precisa de atenção. */
function drawRing(ctx: CanvasRenderingContext2D, at: Point, radius: number, marked: boolean) {
  ctx.strokeStyle = marked ? TEXT : ALERT;
  ctx.lineWidth = marked ? 2 : 1.5;
  ctx.beginPath(); ctx.arc(at.x, at.y, radius + 3, 0, Math.PI * 2); ctx.stroke();
}

function drawItem(ctx: CanvasRenderingContext2D, { placed: { node, r, group }, x, y }: Sprite, alpha: number, marked: boolean) {
  const color = MAP_GROUPS[group].stage;
  if ((node.usageCount ?? 0) > 0 || marked) {
    const glow = r * (marked ? 7 : 5);
    ctx.globalAlpha = alpha * (marked ? 0.9 : 0.45);
    ctx.drawImage(glowSprite(color), x - glow / 2, y - glow / 2, glow, glow);
  }
  ctx.globalAlpha = alpha * (node.status === "disabled" || node.status === "paused" ? 0.5 : 1);
  ctx.beginPath();
  ctx.arc(x, y, node.clonable ? r : r - 0.75, 0, Math.PI * 2);
  ctx.fillStyle = node.clonable ? color : "#10131b";
  ctx.fill();
  if (!node.clonable) { ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.stroke(); }
  if (marked || needsAttention(node)) drawRing(ctx, { x, y }, r, marked);
}

function drawItems(ctx: CanvasRenderingContext2D, { layout, sprites, focus, hoveredId, selectedId }: Scene) {
  for (const { id } of layout.items) {
    const at = sprites.get(id);
    if (!at || at.alpha < 0.02) continue;
    const marked = id === hoveredId || id === selectedId;
    drawItem(ctx, at, at.alpha * (focus && !focus.has(id) && !marked ? 0.22 : 1), marked);
  }
  ctx.globalAlpha = 1;
}

type Box = [left: number, top: number, right: number, bottom: number];
const crosses = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

/** Nomes que cabem sem se cobrir. Aproximar abre espaço e revela mais. */
function drawNames(ctx: CanvasRenderingContext2D, scene: Scene) {
  const { layout, sprites, camera, size, focus, font } = scene;
  const all = camera.zoom >= NAMES_FROM;
  if (!all && !focus) return;
  // O ícone e o nome da parte ficam por cima do desenho: nome nenhum pode passar por baixo deles.
  const taken: Box[] = layout.hubs.flatMap((hub): Box[] => {
    const at = sprites.get(hub.id);
    if (!at) return [];
    const { x, y } = toScreen(camera, size, at);
    const scale = Math.min(1.5, Math.max(0.85, camera.zoom));
    if (layout.mode !== "rede") return [[x - 14 * scale, y - 14 * scale, x + 140 * scale, y + 14 * scale]];
    const drop = y + hub.reach * camera.zoom;
    return [[x - 22 * scale, y - 22 * scale, x + 22 * scale, y + 22 * scale], [x - 68 * scale, drop, x + 68 * scale, drop + 24 * scale]];
  });
  const dots = layout.items.flatMap((item): Box[] => {
    const at = sprites.get(item.id);
    if (!at || at.alpha < 0.6) return [];
    const { x, y } = toScreen(camera, size, at);
    const radius = item.r * camera.zoom;
    return [[x - radius, y - radius, x + radius, y + radius]];
  });
  ctx.font = `500 11px ${font}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  let drawn = 0;
  for (const item of layout.items) {
    if (drawn >= 90) break;
    if (focus ? !focus.has(item.id) : !all) continue;
    const at = sprites.get(item.id);
    if (!at || at.alpha < 0.6) continue;
    const point = toScreen(camera, size, at);
    if (point.x < -80 || point.y < 0 || point.x > size.width || point.y > size.height) continue;
    const { label } = item.node;
    const text = label.length > 26 ? `${label.slice(0, 25).trimEnd()}…` : label;
    const width = ctx.measureText(text).width;
    const away = item.r * camera.zoom + 5;
    // Na rede o nome sai para fora do grupo, à esquerda ou à direita.
    const hub = layout.mode === "rede" ? sprites.get(`cat:${item.categoryId}`) : undefined;
    const sides = [point.x + away, point.x - away - width];
    if (hub && at.x < hub.x) sides.reverse();
    const boxAt = (left: number): Box => [left - 2, point.y - 8, left + width + 4, point.y + 8];
    const left = sides.find((start) => {
      const box = boxAt(start);
      return box[0] > 0 && box[2] < size.width && !taken.some((other) => crosses(box, other)) && !dots.some((other) => crosses(box, other));
    });
    if (left === undefined) continue;
    const box = boxAt(left);
    taken.push(box);
    ctx.fillStyle = "rgba(16, 19, 27, 0.78)";
    ctx.fillRect(box[0], box[1] + 1, box[2] - box[0], 14);
    ctx.fillStyle = "rgba(247, 248, 251, 0.9)";
    ctx.fillText(text, left, point.y);
    drawn++;
  }
}

export function drawScene(ctx: CanvasRenderingContext2D, scene: Scene, density: number) {
  const { camera, size } = scene;
  ctx.setTransform(density, 0, 0, density, 0, 0);
  ctx.clearRect(0, 0, size.width, size.height);
  drawGrid(ctx, camera, size);
  const scale = density * camera.zoom;
  ctx.setTransform(scale, 0, 0, scale, density * (size.width / 2 - camera.x * camera.zoom), density * (size.height / 2 - camera.y * camera.zoom));
  drawWires(ctx, scene);
  drawFrame(ctx, scene);
  drawLinks(ctx, scene);
  drawItems(ctx, scene);
  drawCore(ctx, scene);
  ctx.setTransform(density, 0, 0, density, 0, 0);
  drawNames(ctx, scene);
}
