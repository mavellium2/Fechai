"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSaveFeedback } from "@/components/ui/toast";
import type { AgentIntelligenceGraph, AgentItemSearch, CategoryNodesPage, NeuralCategoryId, NeuralNode, NeuralNodeDetail } from "@/modules/agent-intelligence/types";
import { toggleDocumentReusableAction } from "../../actions";
import { EMPTY_GRAPH_FILTERS, buildGraphView, withFound, type GraphFilters } from "./graph-filter";

/** Listas que cada parte junta, na ordem em que o servidor as entrega. */
const PAGED: Partial<Record<NeuralCategoryId, [string, string?]>> = {
  knowledge: ["item:knowledge:doc:", "item:knowledge:qa:"],
  learnings: ["item:learnings:gap:", "item:learnings:proposal:"],
  evolution: ["item:evolution:audit:"],
};

export type NodeLink = { node: NeuralNode; relation?: string };
type LoadedDetail = { nodeId: string; attempt: number; detail: NeuralNodeDetail | null; failed: boolean };

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

/** 404 não é falha: muitos itens não têm nada além do que o mapa já mostra. */
async function getDetail(url: string): Promise<Pick<LoadedDetail, "detail" | "failed">> {
  try {
    const response = await fetch(url);
    if (response.status === 404) return { detail: null, failed: false };
    return response.ok ? { detail: await response.json() as NeuralNodeDetail, failed: false } : { detail: null, failed: true };
  } catch {
    return { detail: null, failed: true };
  }
}

function linksOf(graph: AgentIntelligenceGraph, nodeId: string | null): NodeLink[] {
  if (!nodeId) return [];
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const links = new Map<string, NodeLink>();
  for (const edge of graph.edges) {
    // De que parte o item é já está no topo do detalhe.
    if (edge.kind === "hierarchy") continue;
    const other = edge.source === nodeId ? edge.target : edge.target === nodeId ? edge.source : null;
    const node = other && !links.has(other) ? byId.get(other) : undefined;
    if (node) links.set(node.id, { node, relation: edge.label });
  }
  return [...links.values()];
}

function appendPage(graph: AgentIntelligenceGraph, page: CategoryNodesPage): AgentIntelligenceGraph {
  const nodeIds = new Set(graph.nodes.map((node) => node.id));
  const edgeIds = new Set(graph.edges.map((edge) => edge.id));
  const added = page.nodes.filter((node) => !nodeIds.has(node.id));
  const nodes = graph.nodes.map((node) => (node.id === `cat:${page.categoryId}`
    ? { ...node, loadedChildren: (node.loadedChildren ?? 0) + added.length, hasMoreChildren: page.hasMore }
    : node));
  return { ...graph, nodes: [...nodes, ...added], edges: [...graph.edges, ...page.edges.filter((edge) => !edgeIds.has(edge.id))] };
}

type Found = AgentItemSearch & { query: string };

/** Pergunta ao servidor depois que a pessoa para de digitar. Se falhar, a busca segue no que já está na tela. */
function useServerSearch(api: string, search: string) {
  const [found, setFound] = useState<Found | null>(null);
  const query = search.trim();
  useEffect(() => {
    if (query.length < 2) return;
    let active = true;
    const timer = window.setTimeout(() => {
      getJson<AgentItemSearch>(`${api}/intelligence/search?q=${encodeURIComponent(query)}`)
        .catch(() => ({ nodes: [], edges: [], capped: false }))
        .then((result) => { if (active) setFound({ ...result, query }); });
    }, 300);
    return () => { active = false; window.clearTimeout(timer); };
  }, [api, query]);
  return { found, setFound, searching: query.length >= 2 && found?.query !== query };
}

/** Dados do mapa: filtros, item aberto, carregamento sob demanda e classificação de documento. */
export function useAgentMap(initialGraph: AgentIntelligenceGraph) {
  const [graph, setGraph] = useState(initialGraph);
  const [filters, setFilters] = useState<GraphFilters>(EMPTY_GRAPH_FILTERS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [openCategory, setOpenCategory] = useState<NeuralCategoryId | null>(null);
  const [loaded, setLoaded] = useState<LoadedDetail | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [loadingCategory, setLoadingCategory] = useState<NeuralCategoryId | null>(null);
  const [failedCategory, setFailedCategory] = useState<NeuralCategoryId | null>(null);
  const classifying = useSaveFeedback({ entity: "documento", action: "update" });
  const api = `/api/admin/agents/${graph.agent.id}`;

  const { found, setFound, searching } = useServerSearch(api, filters.search);
  const all = useMemo(() => withFound(graph, found), [graph, found]);
  const view = useMemo(() => {
    const current = found && found.query === filters.search.trim() ? found : null;
    return buildGraphView(current ? all : graph, filters, undefined, new Set(current?.nodes.map((node) => node.id)));
  }, [graph, all, found, filters]);
  const selected = useMemo(() => all.nodes.find((node) => node.id === selectedId) ?? null, [all.nodes, selectedId]);
  const links = useMemo(() => linksOf(graph, selectedId), [graph, selectedId]);

  const select = useCallback((id: string | null) => setSelectedId(id), []);

  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    getDetail(`${api}/intelligence/node?nodeId=${encodeURIComponent(selectedId)}`)
      .then((result) => { if (active) setLoaded({ nodeId: selectedId, attempt, ...result }); });
    return () => { active = false; };
  }, [selectedId, api, attempt]);

  const current = loaded && loaded.nodeId === selectedId && loaded.attempt === attempt ? loaded : null;

  async function loadMore(categoryId: NeuralCategoryId) {
    setLoadingCategory(categoryId);
    setFailedCategory(null);
    const loadedOf = (prefix: string | undefined) => (prefix ? graph.nodes.filter((node) => node.id.startsWith(prefix)).length : 0);
    const [first, second] = PAGED[categoryId] ?? [];
    try {
      const page = await getJson<CategoryNodesPage>(`${api}/intelligence/nodes?category=${categoryId}&first=${loadedOf(first)}&second=${loadedOf(second)}`);
      setGraph((prev) => appendPage(prev, page));
    } catch {
      setFailedCategory(categoryId);
    } finally {
      setLoadingCategory(null);
    }
  }

  async function classify(documentId: string, reusable: boolean) {
    const saved = await classifying.run(() => toggleDocumentReusableAction({ agentId: graph.agent.id, documentId, reusable }));
    if (!saved.ok) return;
    const scope = reusable ? "reusable" as const : "company_private" as const;
    const mark = (nodes: NeuralNode[]) => nodes.map((node) => (node.id === `item:knowledge:doc:${documentId}` ? { ...node, privacyScope: scope, clonable: reusable } : node));
    setGraph((prev) => ({ ...prev, nodes: mark(prev.nodes) }));
    setFound((prev) => prev && { ...prev, nodes: mark(prev.nodes) });
    // O servidor refaz o motivo do bloqueio: melhor ler de novo do que adivinhar o texto aqui.
    setAttempt((n) => n + 1);
  }

  return {
    graph, filters, setFilters, view, narrowed: view.matchedIds !== null || filters.cutoff !== null, searching, searchCapped: Boolean(found?.capped) && !searching && filters.search.trim().length > 1, selected, links, select, openCategory, setOpenCategory,
    detail: current?.detail ?? null, loadingDetail: Boolean(selectedId) && !current, detailFailed: current?.failed ?? false,
    retryDetail: () => setAttempt((n) => n + 1),
    loadMore, loadingCategory, failedCategory, classify, classifying: classifying.status === "loading",
  };
}

export type AgentMapState = ReturnType<typeof useAgentMap>;
