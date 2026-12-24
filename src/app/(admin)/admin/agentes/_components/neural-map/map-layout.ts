import { NEURAL_CATEGORIES, type NeuralCategoryId, type NeuralNode } from "@/modules/agent-intelligence/types";
import type { Bounds, Point } from "./map-camera";
import { GROUP_OF, MAP_GROUPS, type MapGroupId } from "./map-groups";

export type MapMode = "rede" | "arquitetura" | "tempo";
export type PlacedNode = Point & { id: string; kind: NeuralNode["kind"]; categoryId: NeuralCategoryId; group: MapGroupId; r: number; node: NeuralNode };
/** `inline`: o nome da parte fica ao lado do ícone. Na rede, fica embaixo do grupo. */
export type PlacedHub = PlacedNode & { reach: number };
export type MapPanel = Bounds & { group: MapGroupId };
export type MapCaption = Point & { text: string };
export type MapLayout = {
  mode: MapMode; bounds: Bounds; core: PlacedNode | null; hubs: PlacedHub[]; items: PlacedNode[]; byId: Map<string, PlacedNode>;
  panels: MapPanel[]; captions: MapCaption[]; lines: { from: Point; to: Point }[];
};

const CORE_RADIUS = 54;
const HUB_RADIUS = 20;
/** Distância entre itens vizinhos. */
const STEP = 17;
/** Acima disto o grupo vira uma mancha. O total continua escrito e a lista tem todos. */
export const MAX_PER_CATEGORY = 60;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/** Quanto mais usado, maior. Raiz do logaritmo: 1.000 consultas não podem engolir o mapa. */
export function itemRadius(usage: number | undefined): number {
  return 4 + Math.min(4, Math.log10(1 + Math.max(0, usage ?? 0)) * 1.6);
}

const when = (node: NeuralNode) => node.createdAt ?? node.updatedAt ?? null;

function groupItems(nodes: readonly NeuralNode[]): Map<NeuralCategoryId, NeuralNode[]> {
  const groups = new Map<NeuralCategoryId, NeuralNode[]>(NEURAL_CATEGORIES.map((category) => [category.id, []]));
  for (const node of nodes) if (node.kind === "item") groups.get(node.categoryId)?.push(node);
  // O mais usado primeiro: na rede ele fica encostado no centro do grupo.
  for (const list of groups.values()) list.sort((a, b) => (b.usageCount ?? 0) - (a.usageCount ?? 0) || a.id.localeCompare(b.id));
  return groups;
}

const place = (node: NeuralNode, x: number, y: number, r: number): PlacedNode => ({ id: node.id, kind: node.kind, categoryId: node.categoryId, group: GROUP_OF[node.categoryId], node, x, y, r });

type Parts = { core: NeuralNode | undefined; hubs: Map<NeuralCategoryId, NeuralNode>; items: Map<NeuralCategoryId, NeuralNode[]> };
type Draft = Omit<MapLayout, "byId" | "mode" | "bounds">;
const draft = (): Draft => ({ core: null, hubs: [], items: [], panels: [], captions: [], lines: [] });

const clusterReach = (count: number) => Math.sqrt(34 ** 2 + (count * STEP ** 2) / Math.PI) + 8;

/** Percorre a elipse em passos curtos e devolve o ponto a cada distância pedida. */
function alongEllipse(a: number, b: number, distances: number[], start: number): Point[] {
  const points: Point[] = [];
  const steps = 2_000;
  let walked = 0;
  let previous = { x: a * Math.cos(start), y: b * Math.sin(start) };
  for (let i = 1; i <= steps * 1.2 && points.length < distances.length; i++) {
    const angle = start + (i / steps) * Math.PI * 2;
    const next = { x: a * Math.cos(angle), y: b * Math.sin(angle) };
    walked += Math.hypot(next.x - previous.x, next.y - previous.y);
    if (walked >= distances[points.length]) points.push(next);
    previous = next;
  }
  while (points.length < distances.length) points.push(previous);
  return points;
}

/** A volta cresce com a soma dos grupos, então nenhum encosta no outro. */
function ringCenters(reach: number[], aspect: number): Point[] {
  const gap = 50;
  const wide = Math.min(2.4, Math.max(1.2, aspect * 1.1));
  const total = reach.reduce((sum, value) => sum + value * 2 + gap, 0);
  // Perímetro de Ramanujan para uma elipse de altura 1.
  const unit = Math.PI * (3 * (wide + 1) - Math.sqrt((3 * wide + 1) * (wide + 3)));
  const scale = Math.max(CORE_RADIUS + 40 + Math.max(0, ...reach), total / unit);
  const share = (scale * unit) / Math.max(1, total);
  let walked = 0;
  const distances = reach.map((value) => { const middle = walked + (value + gap / 2) * share; walked += (value * 2 + gap) * share; return middle; });
  return alongEllipse(wide * scale, scale, distances, Math.PI * 0.86);
}

/** Em pé, a volta espremeria os nomes em cima e embaixo: os grupos descem dos dois lados do agente. */
function columnCenters(reach: number[], leftHead: number): Point[] {
  const gap = 58;
  const half = Math.ceil(reach.length / 2);
  const indexes = reach.map((_, index) => index);
  // A ordem continua a da volta, no sentido do relógio, para cada papel ficar junto.
  const right = indexes.slice(leftHead, leftHead + half);
  const left = [...indexes.slice(0, leftHead).reverse(), ...indexes.slice(leftHead + half).reverse()];
  const x = CORE_RADIUS + 28 + Math.max(0, ...reach);
  const centers: Point[] = reach.map(() => ({ x: 0, y: 0 }));
  for (const [side, column] of [[-1, left], [1, right]] as const) {
    let y = -column.reduce((sum, index) => sum + reach[index] * 2 + gap, 0) / 2;
    for (const index of column) { centers[index] = { x: side * x, y: y + reach[index] }; y += reach[index] * 2 + gap; }
  }
  return centers;
}

/** Um grupo de neurônios por parte, em volta do agente. */
function networkLayout({ core, hubs, items }: Parts, portrait: boolean, aspect: number): Draft {
  const out = draft();
  if (core) out.core = place(core, 0, 0, CORE_RADIUS);
  const order = Object.values(MAP_GROUPS).flatMap((group) => group.categories).filter((id) => hubs.has(id));
  const reach = order.map((id) => clusterReach(Math.min(MAX_PER_CATEGORY, items.get(id)?.length ?? 0)));
  const centers = portrait ? columnCenters(reach, order.filter((id) => GROUP_OF[id] === "brain").length) : ringCenters(reach, aspect);
  order.forEach((id, index) => {
    const center = centers[index];
    out.hubs.push({ ...place(hubs.get(id)!, center.x, center.y, HUB_RADIUS), reach: reach[index] });
    (items.get(id) ?? []).slice(0, MAX_PER_CATEGORY).forEach((node, i) => {
      const distance = Math.sqrt(34 ** 2 + (i * STEP ** 2) / Math.PI);
      const angle = i * GOLDEN_ANGLE + index;
      out.items.push(place(node, center.x + distance * Math.cos(angle), center.y + distance * Math.sin(angle), itemRadius(node.usageCount)));
    });
  });
  return out;
}

/** O caminho de uma mensagem pelo agente. */
export const STAGES: { label: string; categories: NeuralCategoryId[] }[] = [
  { label: "Entrada", categories: ["integrations"] },
  { label: "Contexto", categories: ["knowledge", "sources", "memories", "learnings", "company_knowledge"] },
  { label: "Modelo", categories: ["core", "objectives", "personality", "rules"] },
  { label: "Ação", categories: ["tools", "flows"] },
  { label: "Registro", categories: ["evolution", "relationships"] },
];
const BLOCK = { width: 184, header: 44, perRow: 9, pad: 20, gap: 16, column: 220 };
const blockHeight = (count: number) => BLOCK.header + Math.max(1, Math.ceil(count / BLOCK.perRow)) * STEP + 8;

function addBlock(out: Draft, hub: NeuralNode, list: NeuralNode[], left: number, top: number) {
  const shown = list.slice(0, MAX_PER_CATEGORY);
  const height = blockHeight(shown.length);
  out.panels.push({ x: left, y: top, width: BLOCK.width, height, group: GROUP_OF[hub.categoryId] });
  out.hubs.push({ ...place(hub, left + BLOCK.pad + 2, top + 24, 13), reach: BLOCK.width / 2 });
  shown.forEach((node, i) => out.items.push(place(node, left + BLOCK.pad + (i % BLOCK.perRow) * STEP, top + BLOCK.header + 7 + Math.floor(i / BLOCK.perRow) * STEP, itemRadius(node.usageCount))));
  return height;
}

function architectureLayout({ core, hubs, items }: Parts, portrait: boolean): Draft {
  const out = draft();
  let row = 0;
  STAGES.forEach((stage, index) => {
    const ids = stage.categories.filter((id) => hubs.has(id));
    const heights = ids.map((id) => blockHeight(Math.min(MAX_PER_CATEGORY, items.get(id)?.length ?? 0)));
    const holdsCore = stage.label === "Modelo" && core;
    const coreRoom = holdsCore ? CORE_RADIUS * 2 + 40 : 0;
    if (portrait) {
      // Em pé, as etapas descem a tela com dois blocos por linha.
      out.captions.push({ text: stage.label, x: 0, y: row });
      row += 16;
      if (holdsCore) { out.core = place(core, 0, row + CORE_RADIUS + 6, CORE_RADIUS); row += coreRoom; }
      for (let i = 0; i < ids.length; i += 2) {
        const pair = ids.slice(i, i + 2);
        const width = pair.length * BLOCK.width + (pair.length - 1) * BLOCK.gap;
        pair.forEach((id, j) => addBlock(out, hubs.get(id)!, items.get(id) ?? [], -width / 2 + j * (BLOCK.width + BLOCK.gap), row));
        row += Math.max(...heights.slice(i, i + 2)) + BLOCK.gap;
      }
      row += 14;
      return;
    }
    const height = heights.reduce((sum, value) => sum + value, 0) + BLOCK.gap * Math.max(0, ids.length - 1) + coreRoom;
    const left = (index - (STAGES.length - 1) / 2) * BLOCK.column - BLOCK.width / 2;
    let top = -height / 2;
    out.captions.push({ text: stage.label, x: left + BLOCK.width / 2, y: top - 20 });
    if (holdsCore) { out.core = place(core, left + BLOCK.width / 2, top + CORE_RADIUS + 6, CORE_RADIUS); top += coreRoom; }
    ids.forEach((id) => { top += addBlock(out, hubs.get(id)!, items.get(id) ?? [], left, top) + BLOCK.gap; });
  });
  return out;
}

const LANE = { height: 46, undated: 228, start: 272 };
const month = (time: number) => new Date(time).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", month: "short", year: "2-digit" }).replace(" de ", " ").replace(".", "");

/** Uma faixa por parte e cada item na data em que entrou. */
function timeLayout({ core, hubs, items }: Parts, portrait: boolean): Draft {
  const out = draft();
  const width = portrait ? 200 : 860;
  const order = Object.values(MAP_GROUPS).flatMap((group) => group.categories).filter((id) => hubs.has(id));
  const times = [...items.values()].flat().flatMap((node) => { const at = when(node); return at ? [Date.parse(at)] : []; });
  const first = times.length ? Math.min(...times) : 0;
  const last = Math.max(first + 86_400_000, ...times);
  const xOf = (time: number) => LANE.start + ((time - first) / (last - first)) * width;
  const bottom = order.length * LANE.height;
  // Em pé não há largura para o agente ao lado das faixas: ele sobe.
  if (core) out.core = portrait ? place(core, (LANE.start + width) / 2, -112, CORE_RADIUS) : place(core, -120, bottom / 2, CORE_RADIUS);
  if ([...items.values()].flat().some((node) => !when(node))) out.captions.push({ text: "sem data", x: LANE.undated, y: -18 });

  const months: Date[] = [];
  for (const at = new Date(first); times.length && months.length < 240;) {
    at.setUTCDate(1); at.setUTCHours(3, 0, 0, 0); at.setUTCMonth(at.getUTCMonth() + 1);
    if (at.getTime() >= last) break;
    months.push(new Date(at));
  }
  const every = Math.ceil(months.length / (portrait ? 3 : 9)) || 1;
  months.filter((_, i) => i % every === 0).forEach((at) => {
    const x = xOf(at.getTime());
    // Perto demais do "sem data", os dois textos se cobririam.
    if (x - LANE.undated < 70) return;
    out.lines.push({ from: { x, y: -6 }, to: { x, y: bottom } });
    out.captions.push({ text: month(at.getTime()), x, y: -18 });
  });

  order.forEach((id, lane) => {
    const y = lane * LANE.height + LANE.height / 2;
    out.hubs.push({ ...place(hubs.get(id)!, 16, y, 13), reach: 80 });
    out.lines.push({ from: { x: LANE.start - 14, y }, to: { x: LANE.start + width + 14, y } });
    const stacked = new Map<number, number>();
    (items.get(id) ?? []).slice(0, MAX_PER_CATEGORY).forEach((node) => {
      const at = when(node);
      const x = at ? xOf(Date.parse(at)) : LANE.undated;
      // Itens do mesmo dia se empilham em vez de se esconder.
      const slot = Math.round(x / 12);
      const depth = stacked.get(slot) ?? 0;
      stacked.set(slot, depth + 1);
      out.items.push(place(node, slot * 12 + Math.floor(depth / 3) * 4, y + [0, -12, 12][depth % 3], itemRadius(node.usageCount)));
    });
  });
  return out;
}

function boundsOf({ core, hubs, items, panels, captions, lines }: Draft, mode: MapMode): Bounds {
  const boxes = [
    ...[...(core ? [core] : []), ...items].map(({ x, y, r }) => [x - r, y - r, x + r, y + r]),
    // Na rede o nome da parte fica embaixo do grupo.
    ...hubs.map(({ x, y, reach }) => (mode === "rede" ? [x - Math.max(reach, 62), y - reach, x + Math.max(reach, 62), y + reach + 26] : [x - 14, y - 14, x + 14, y + 14])),
    ...panels.map((panel) => [panel.x, panel.y, panel.x + panel.width, panel.y + panel.height]),
    ...captions.map(({ x, y }) => [x - 30, y - 10, x + 30, y + 10]),
    ...lines.map(({ from, to }) => [from.x, from.y, to.x, to.y]),
  ];
  if (boxes.length === 0) return { x: -1, y: -1, width: 2, height: 2 };
  const x = Math.min(...boxes.map((box) => box[0]));
  const y = Math.min(...boxes.map((box) => box[1]));
  return { x, y, width: Math.max(...boxes.map((box) => box[2])) - x, height: Math.max(...boxes.map((box) => box[3])) - y };
}

const LAYOUTS = { rede: networkLayout, arquitetura: architectureLayout, tempo: timeLayout };

/** Posição de tudo em um plano próprio. A câmera cuida de caber na tela. `aspect` é a proporção do espaço, para a rede aproveitar a largura. */
export function layoutMap(nodes: readonly NeuralNode[], mode: MapMode, portrait = false, aspect = 1.6): MapLayout {
  const parts: Parts = {
    core: nodes.find((node) => node.kind === "core"),
    hubs: new Map(nodes.filter((node) => node.kind === "category").map((node) => [node.categoryId, node])),
    items: groupItems(nodes),
  };
  const out = LAYOUTS[mode](parts, portrait, aspect);
  const placed = [...(out.core ? [out.core] : []), ...out.hubs, ...out.items];
  return { ...out, mode, bounds: boundsOf(out, mode), byId: new Map(placed.map((node) => [node.id, node])) };
}

/** Item mais perto do cursor ou do dedo. O alvo é maior que o desenho. */
export function nearestItem(layout: MapLayout, at: Point, reach: number, visible: (id: string) => boolean = () => true): PlacedNode | null {
  let best: PlacedNode | null = null;
  let distance = Infinity;
  for (const item of layout.items) {
    const current = Math.hypot(item.x - at.x, item.y - at.y);
    if (current <= Math.max(reach, item.r) && current < distance && visible(item.id)) { best = item; distance = current; }
  }
  return best;
}

export type Curve = { from: Point; a: Point; b: Point; to: Point };

/** Onde o fio do agente chega na parte. Na arquitetura é a borda do bloco virada para o agente. */
export function hubAnchor(mode: MapMode, hub: Point, core: Point): Point {
  if (mode !== "arquitetura") return hub;
  const left = hub.x - BLOCK.pad - 2;
  if (core.x > left + BLOCK.width) return { x: left + BLOCK.width, y: hub.y };
  return core.x < left ? { x: left, y: hub.y } : hub;
}

/**
 * Ligação entre dois nós. Na arquitetura e no tempo ela corre na horizontal, como um fio.
 * Na rede, ligação entre itens passa perto do agente para não cortar os outros grupos.
 */
export function curveBetween(mode: MapMode, from: Point, to: Point, core: Point | null, cross: boolean): Curve {
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  if (mode !== "rede") {
    // Itens na mesma coluna precisam de barriga para o fio não virar um risco por cima dos outros.
    const reach = cross && Math.abs(to.x - from.x) < 60 ? Math.max(from.x, to.x) + 70 : middle.x;
    return { from, to, a: { x: reach, y: from.y }, b: { x: reach, y: to.y } };
  }
  const pull = cross && core ? 0.45 : 0;
  const bend = pull && core
    ? { x: middle.x + (core.x - middle.x) * pull, y: middle.y + (core.y - middle.y) * pull }
    : { x: middle.x - (to.y - from.y) * 0.14, y: middle.y + (to.x - from.x) * 0.14 };
  const toward = (end: Point): Point => ({ x: end.x + (bend.x - end.x) * (2 / 3), y: end.y + (bend.y - end.y) * (2 / 3) });
  return { from, to, a: toward(from), b: toward(to) };
}

export function pointOn({ from, a, b, to }: Curve, t: number): Point {
  const u = 1 - t;
  const [p, q, r, s] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return { x: p * from.x + q * a.x + r * b.x + s * to.x, y: p * from.y + q * a.y + r * b.y + s * to.y };
}
