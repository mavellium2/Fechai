import { ACTION_BY_KEY, type ActionKey } from "@/modules/agent-engine/actions";
import { RECESSES_KEY } from "@/modules/agent-engine/recesses";
import { DOCUMENT_SOURCE_LABEL } from "./clone-policy";
import type { AgentRawSnapshot } from "./graph-snapshot";
import {
  addCompanyEvolutionAndRelationshipNodes,
  addCoreAndPersonalityNodes,
  addEdge,
  addFlowsAndIntegrationsNodes,
  addKnowledgeAndSourcesNodes,
  addLearningsNodes,
  addMemoriesNodes,
  addNode,
  addRulesAndToolsNodes,
  type GraphAcc,
} from "./graph-nodes";
import { catNodeId } from "./node-builders";
import {
  NEURAL_CATEGORIES,
  NEURAL_CATEGORY_BY_ID,
  type AgentIntelligenceGraph,
  type AgentTech,
  type EvolutionEvent,
  type EvolutionTimelinePoint,
  type LinkedCompanySummary,
  type NeuralCategoryId,
  type NeuralDashboardMetrics,
} from "./types";

function createAcc(): GraphAcc {
  const categoryTotals = Object.fromEntries(
    NEURAL_CATEGORIES.map((c) => [c.id, { total: 0, loaded: 0, hasMore: false }]),
  ) as GraphAcc["categoryTotals"];
  return { nodes: [], edges: [], nodeIds: new Set(), edgeIds: new Set(), categoryTotals };
}

const monthKey = (date: Date) => date.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }).slice(0, 7);

/** Contagem por mês, do primeiro registro até `until` (ou o último registro). Mês parado aparece com zero. */
export function monthlySeries(dates: AgentRawSnapshot["activityDates"], until?: Date): EvolutionTimelinePoint[] {
  const count = (list: Date[]) => {
    const months = new Map<string, number>();
    for (const date of list) months.set(monthKey(date), (months.get(monthKey(date)) ?? 0) + 1);
    return months;
  };
  const [knowledge, learnings, changes] = [count(dates.knowledge), count(dates.learnings), count(dates.changes)];
  const active = [...knowledge.keys(), ...learnings.keys(), ...changes.keys()].sort();
  if (active.length === 0) return [];
  const last = [active[active.length - 1], until ? monthKey(until) : ""].sort()[1];

  const series: EvolutionTimelinePoint[] = [];
  let cumulative = 0;
  let [year, month] = active[0].split("-").map(Number);
  for (let key = active[0]; key <= last; ) {
    cumulative += (knowledge.get(key) ?? 0) + (learnings.get(key) ?? 0);
    series.push({
      periodKey: key, label: `${key.slice(5)}/${key.slice(2, 4)}`,
      knowledgeAdded: knowledge.get(key) ?? 0, learningsConsolidated: learnings.get(key) ?? 0,
      configChanges: changes.get(key) ?? 0, cumulativeKnowledge: cumulative,
    });
    if (++month > 12) { month = 1; year++; }
    key = `${year}-${String(month).padStart(2, "0")}`;
  }
  return series;
}

function buildTimeline(s: AgentRawSnapshot): { events: EvolutionEvent[]; series: EvolutionTimelinePoint[] } {
  const events: EvolutionEvent[] = [
    ...s.documents.map((doc) => ({
      id: `ev:doc:${doc.id}`, nodeId: `item:knowledge:doc:${doc.id}`, categoryId: "knowledge" as const,
      title: `Documento adicionado: ${doc.title}`,
      description: doc.reusable ? "Pode ser copiado para outra empresa." : "Fica só nesta empresa.",
      origin: DOCUMENT_SOURCE_LABEL[doc.sourceKind] ?? "Documento", actor: null, occurredAt: doc.createdAt.toISOString(),
      privacyScope: (doc.reusable ? "reusable" : "company_private") as "reusable" | "company_private",
    })),
    ...s.knowledgeGaps.filter((g) => g.answeredAt).map((gap) => ({
      id: `ev:gap:${gap.id}`, nodeId: `item:learnings:gap:${gap.id}`, categoryId: "learnings" as const,
      title: `Aprendeu a responder: ${gap.question.slice(0, 72)}`,
      description: gap.askedCount === 1 ? "Perguntado 1 vez por contatos." : `Perguntado ${gap.askedCount} vezes por contatos.`,
      origin: gap.answeredByRole === "mavellium" ? "Mavellium" : "Empresa",
      actor: gap.answeredByLabel, occurredAt: gap.answeredAt!.toISOString(),
      privacyScope: "company_private" as const,
    })),
    ...s.proposals.filter((p) => p.appliedAt).map((prop) => ({
      id: `ev:prop:${prop.id}`, nodeId: `item:learnings:proposal:${prop.id}`, categoryId: "learnings" as const,
      title: "Correção de comportamento aplicada",
      description: prop.reason.slice(0, 120) || "Sem motivo informado.",
      origin: "Proposta revisada", actor: prop.decidedByEmail, occurredAt: prop.appliedAt!.toISOString(),
      privacyScope: "company_private" as const,
    })),
    ...s.auditEvents.map((ev) => ({
      id: `ev:audit:${ev.id}`, nodeId: `item:evolution:audit:${ev.id}`, categoryId: "evolution" as const,
      title: ev.label, description: ev.targetLabel || s.agent.name,
      origin: ev.actorRole, actor: ev.actorEmail, occurredAt: ev.createdAt.toISOString(),
      privacyScope: "system_config" as const,
    })),
  ].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

  return { events: events.slice(0, 60), series: monthlySeries(s.activityDates, new Date()) };
}

function buildLinkedCompanies(s: AgentRawSnapshot): LinkedCompanySummary[] {
  const map = new Map<string, LinkedCompanySummary>();
  map.set(s.agent.tenantId, {
    tenantId: s.agent.tenantId, tenantName: s.agent.tenantName, relation: "owner",
    agentId: s.agent.id, agentName: s.agent.name, businessSegment: s.agent.tenantSegment,
  });
  if (s.relationships.clonedFrom && !map.has(s.relationships.clonedFrom.tenantId)) {
    const src = s.relationships.clonedFrom;
    map.set(src.tenantId, {
      tenantId: src.tenantId, tenantName: src.tenantName, relation: "clone_source",
      agentId: src.id, agentName: src.name, businessSegment: src.segment,
    });
  }
  for (const clone of s.relationships.clonesOut) {
    if (!map.has(clone.destinationTenantId) && clone.targetAgentId) {
      map.set(clone.destinationTenantId, {
        tenantId: clone.destinationTenantId, tenantName: clone.destinationTenantName,
        relation: "clone_target", agentId: clone.targetAgentId, agentName: clone.targetAgentName,
        businessSegment: clone.destinationSegment,
      });
    }
  }
  return [...map.values()];
}

function finalizeCategoryTotals(acc: GraphAcc, s: AgentRawSnapshot) {
  const loadedByCat = new Map<NeuralCategoryId, number>();
  for (const node of acc.nodes) {
    if (node.kind === "item") loadedByCat.set(node.categoryId, (loadedByCat.get(node.categoryId) ?? 0) + 1);
  }
  const trueTotals: Partial<Record<NeuralCategoryId, number>> = {
    knowledge: s.totalDocumentsCount + s.totalKnowledgeItemsCount,
    learnings: s.totalGapsCount + s.totalProposalsCount + (s.satisfaction.total > 0 ? 1 : 0),
    evolution: s.totalAuditCount,
  };
  for (const cat of NEURAL_CATEGORIES) {
    const loaded = loadedByCat.get(cat.id) ?? 0;
    const total = Math.max(loaded, trueTotals[cat.id] ?? loaded);
    acc.categoryTotals[cat.id] = { total, loaded, hasMore: total > loaded };
    const catNode = acc.nodes.find((n) => n.id === catNodeId(cat.id));
    if (catNode) {
      catNode.totalChildren = total;
      catNode.loadedChildren = loaded;
      catNode.hasMoreChildren = total > loaded;
    }
  }
}

function buildMetrics(
  acc: GraphAcc,
  s: AgentRawSnapshot,
  timeline: EvolutionEvent[],
  evolutionSeries: EvolutionTimelinePoint[],
  linkedCompaniesCount: number,
): NeuralDashboardMetrics {
  const catalogActions = s.actions.filter((a) => a.key !== RECESSES_KEY && ACTION_BY_KEY[a.key as ActionKey]?.status !== "disabled");
  return {
    totalKnowledge: s.totalDocumentsCount + s.totalKnowledgeItemsCount,
    reusableKnowledge: s.reusableDocumentsCount,
    privateKnowledge: Math.max(0, s.totalDocumentsCount - s.reusableDocumentsCount) + s.totalKnowledgeItemsCount,
    totalChunks: s.totalChunksCount,
    totalMemories: s.memories.summarizedConversations + s.memories.insightsCount + s.memories.variableUsageByKey.reduce((sum, v) => sum + v.filledCount, 0),
    totalLearnings: s.answeredGapsCount + s.totalKnowledgeItemsCount + s.appliedProposalsCount + s.campaignDocsCount,
    openKnowledgeGaps: s.openGapsCount,
    totalConnections: acc.edges.length,
    totalNodes: acc.nodes.length,
    linkedCompanies: linkedCompaniesCount,
    knowledgeSourcesCount: s.onboardingSources.length + s.documents.filter((d) => Boolean(d.fileUrl)).length,
    availableTools: catalogActions.length,
    activeTools: catalogActions.filter((a) => a.enabled).length,
    totalToolUsages: catalogActions.reduce((sum, a) => sum + a.usageCount, 0),
    totalConversations: s.memories.totalConversations,
    avgSatisfactionRating: s.satisfaction.avgRating,
    satisfactionCount: s.satisfaction.total,
    recentLearnings: timeline.filter((e) => e.categoryId === "learnings" || e.categoryId === "knowledge").slice(0, 6).map((e) => ({
      id: e.id, nodeId: e.nodeId, title: e.title, origin: e.origin, createdAt: e.occurredAt, privacyScope: e.privacyScope,
    })),
    topUsedKnowledge: [...s.documents]
      .filter((d) => d.retrievalCount > 0)
      .sort((a, b) => b.retrievalCount - a.retrievalCount)
      .slice(0, 5)
      .map((d) => ({ id: d.id, nodeId: `item:knowledge:doc:${d.id}`, title: d.title, retrievalCount: d.retrievalCount, reusable: d.reusable })),
    categoryDistribution: NEURAL_CATEGORIES.filter((c) => c.id !== "core").map((c) => ({
      categoryId: c.id, label: NEURAL_CATEGORY_BY_ID[c.id].shortLabel,
      count: acc.categoryTotals[c.id].total,
    })),
    evolutionSeries,
  };
}

function buildTech(s: AgentRawSnapshot, metrics: NeuralDashboardMetrics, nodes: GraphAcc["nodes"]): AgentTech {
  const channels = nodes.filter((node) => node.kind === "item" && node.categoryId === "integrations");
  return {
    model: s.activeAiModel, embeddingModel: s.embedding.model, embeddingDims: s.embedding.dims,
    promptChars: s.agent.systemPrompt.length, promptVersions: s.promptVersionsCount,
    chunks: s.totalChunksCount, retrievals: s.totalRetrievals, toolRuns: metrics.totalToolUsages,
    tools: { active: metrics.activeTools, total: metrics.availableTools },
    channels: { active: channels.filter((node) => node.status === "connected").length, total: channels.length },
    mcpTokens: s.integrations.activeMcpTokens,
  };
}

/** Constrói o grafo neural completo, métricas do dashboard e linha do tempo (puro). */
export function buildIntelligenceGraph(s: AgentRawSnapshot): AgentIntelligenceGraph {
  const acc = createAcc();
  const coreId = `core:${s.agent.id}`;
  const tenant = { tenantId: s.agent.tenantId, tenantName: s.agent.tenantName };

  addNode(acc, {
    id: coreId, kind: "core", categoryId: "core", label: s.agent.name, subtitle: s.agent.tenantName,
    description: s.agent.objective || "Núcleo central do agente", privacyScope: "system_config",
    clonable: false, origin: "Núcleo do agente", ...tenant, createdAt: s.agent.createdAt.toISOString(),
    updatedAt: s.agent.updatedAt.toISOString(), status: s.agent.enabled ? "enabled" : "disabled",
  });

  for (const cat of NEURAL_CATEGORIES) {
    const id = catNodeId(cat.id);
    addNode(acc, {
      id, kind: "category", categoryId: cat.id, label: cat.label, subtitle: cat.shortLabel,
      description: cat.description, privacyScope: cat.defaultScope, clonable: cat.defaultScope === "reusable",
      origin: "Configuração do agente", ...tenant,
    });
    addEdge(acc, { id: `core->${id}`, source: coreId, target: id, kind: "hierarchy" });
  }

  addCoreAndPersonalityNodes(acc, s);
  addRulesAndToolsNodes(acc, s);
  addFlowsAndIntegrationsNodes(acc, s);
  addKnowledgeAndSourcesNodes(acc, s);
  addMemoriesNodes(acc, s);
  addLearningsNodes(acc, s);
  addCompanyEvolutionAndRelationshipNodes(acc, s);
  finalizeCategoryTotals(acc, s);

  const { events: timeline, series } = buildTimeline(s);
  const linkedCompanies = buildLinkedCompanies(s);
  const metrics = buildMetrics(acc, s, timeline, series, linkedCompanies.length);

  return {
    agent: {
      id: s.agent.id, name: s.agent.name, tenantId: s.agent.tenantId, tenantName: s.agent.tenantName,
      enabled: s.agent.enabled, isPrimary: s.agent.isPrimary, objective: s.agent.objective,
      createdAt: s.agent.createdAt.toISOString(), updatedAt: s.agent.updatedAt.toISOString(),
      activeAiModel: s.activeAiModel, clonedFromAgentId: s.agent.clonedFromAgentId,
    },
    nodes: acc.nodes, edges: acc.edges, metrics, tech: buildTech(s, metrics, acc.nodes), timeline, linkedCompanies,
    categoryTotals: acc.categoryTotals, generatedAt: new Date().toISOString(),
  };
}
