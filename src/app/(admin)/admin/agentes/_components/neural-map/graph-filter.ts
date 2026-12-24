import {
  NEURAL_CATEGORIES,
  type AgentIntelligenceGraph, type NeuralCategoryId, type NeuralCategoryMeta, type NeuralNode, type PrivacyScope,
} from "@/modules/agent-intelligence/types";

export type GraphFilters = {
  search: string;
  category: NeuralCategoryId | "all";
  scope: PrivacyScope | "all";
  company: string;
  days: "all" | "7" | "30" | "90";
  /** Mostra o mapa como era até esta data. */
  cutoff: string | null;
};

export const EMPTY_GRAPH_FILTERS: GraphFilters = { search: "", category: "all", scope: "all", company: "all", days: "all", cutoff: null };

const plain = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

function matchesItem(node: NeuralNode, filters: GraphFilters, query: string, since: number | null): boolean {
  if (filters.category !== "all" && node.categoryId !== filters.category) return false;
  if (filters.scope !== "all" && node.privacyScope !== filters.scope) return false;
  if (filters.company !== "all" && node.tenantId !== filters.company) return false;
  if (since !== null && !(node.createdAt && new Date(node.createdAt).getTime() >= since)) return false;
  return !query || [node.label, node.subtitle ?? "", node.preview ?? ""].some((text) => plain(text).includes(query));
}

export type CategoryEntry = { category: NeuralCategoryMeta; node: NeuralNode | undefined; items: NeuralNode[] };

/** Quanto mostrar ao lado da parte. Sem filtro é o total real, mesmo do que ainda não foi carregado. */
export function entryCount(entry: CategoryEntry | undefined, narrowed: boolean): number {
  if (!entry) return 0;
  return narrowed ? entry.items.length : Math.max(entry.items.length, entry.node?.totalChildren ?? 0);
}

export type GraphView = {
  nodes: NeuralNode[];
  edges: AgentIntelligenceGraph["edges"];
  /** `null` quando não há filtro: nada fica esmaecido. */
  matchedIds: Set<string> | null;
  matchCount: number;
  entries: CategoryEntry[];
};

/** Uma conta só para o mapa e para a lista: os dois sempre mostram o mesmo resultado. */
export function buildGraphView(graph: Pick<AgentIntelligenceGraph, "nodes" | "edges">, filters: GraphFilters, now = Date.now(), foundIds: ReadonlySet<string> = new Set()): GraphView {
  const { cutoff } = filters;
  const nodes = graph.nodes.filter((node) => !(cutoff && node.kind === "item" && node.createdAt && node.createdAt > cutoff));
  const visible = new Set(nodes.map((node) => node.id));
  const edges = graph.edges.filter((edge) => visible.has(edge.source) && visible.has(edge.target));

  const query = plain(filters.search.trim());
  const since = filters.days === "all" ? null : now - Number(filters.days) * 86_400_000;
  const filtering = Boolean(query) || since !== null || filters.category !== "all" || filters.scope !== "all" || filters.company !== "all";
  const items = nodes.filter((node) => node.kind === "item" && (!filtering || matchesItem(node, filters, foundIds.has(node.id) ? "" : query, since)));

  const byId = new Map(nodes.map((node) => [node.id, node]));
  const entries = NEURAL_CATEGORIES
    .map((category) => ({ category, node: byId.get(`cat:${category.id}`), items: items.filter((item) => item.categoryId === category.id) }))
    .filter((entry) => entry.items.length > 0 || (!filtering && entry.node));

  const core = nodes.filter((node) => node.kind === "core").map((node) => node.id);
  const matchedIds = filtering ? new Set([...core, ...items.flatMap((item) => [item.id, `cat:${item.categoryId}`])]) : null;
  return { nodes, edges, matchedIds, matchCount: items.length, entries };
}

/** A busca acha itens que o mapa ainda não carregou. Eles entram só na lista, sem mexer na contagem das páginas. */
export function withFound<T extends Pick<AgentIntelligenceGraph, "nodes" | "edges">>(graph: T, found: Pick<AgentIntelligenceGraph, "nodes" | "edges"> | null): T {
  const known = new Set(graph.nodes.map((node) => node.id));
  const added = found?.nodes.filter((node) => !known.has(node.id)) ?? [];
  if (!found || added.length === 0) return graph;
  const ids = new Set(added.map((node) => node.id));
  return { ...graph, nodes: [...graph.nodes, ...added], edges: [...graph.edges, ...found.edges.filter((edge) => ids.has(edge.target))] };
}

/** Datas em que algo entrou no mapa: são as paradas do controle de tempo. */
export function timelineStops(nodes: readonly NeuralNode[]): string[] {
  const byDay = new Map<string, string>();
  for (const { kind, createdAt } of nodes) {
    if (kind !== "item" || !createdAt) continue;
    const day = createdAt.slice(0, 10);
    if (createdAt > (byDay.get(day) ?? "")) byDay.set(day, createdAt);
  }
  return [...byDay.values()].sort();
}
