import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { eventLabel } from "@/modules/audit/events";
import { auditWhere } from "./graph-loader";
import { auditNode, documentNode, gapNode, hierarchyEdge, proposalNode, taughtNode } from "./node-builders";
import type { CategoryNodesPage, NeuralCategoryId, NeuralNode } from "./types";

export const CATEGORY_PAGE_SIZE = 20;

type Agent = { id: string; tenantId: string; tenantName: string };
/** Quantos itens de cada lista o mapa já tem. Conhecimento e aprendizados juntam duas listas. */
export type LoadedCounts = { first: number; second: number };
type Source = { count: () => Promise<number>; load: (skip: number, take: number) => Promise<NeuralNode[]> };

/** A ordem é a mesma do mapa inicial (`graph-loader`), com desempate por id: sem ele, itens empatados somem entre páginas. */
function sourcesOf(categoryId: NeuralCategoryId, agent: Agent): Source[] {
  const { tenantId } = agent;
  const owner = { tenantId, tenantName: agent.tenantName };
  if (categoryId === "knowledge") {
    const documents = { tenantId, agentId: agent.id };
    const taught = { tenantId, active: true };
    return [
      {
        count: () => prisma.knowledgeDocument.count({ where: documents }),
        load: async (skip, take) => {
          const [docs, gaps] = await Promise.all([
            prisma.knowledgeDocument.findMany({ where: documents, orderBy: [{ retrievalCount: "desc" }, { createdAt: "desc" }, { id: "asc" }], skip, take }),
            prisma.knowledgeGap.findMany({ where: { tenantId, documentId: { not: null } }, select: { documentId: true } }),
          ]);
          const fromGaps = new Set(gaps.flatMap((gap) => gap.documentId ?? []));
          return docs.map((doc) => documentNode(doc, fromGaps, owner));
        },
      },
      {
        count: () => prisma.knowledgeItem.count({ where: taught }),
        load: async (skip, take) => (await prisma.knowledgeItem.findMany({ where: taught, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip, take })).map((item) => taughtNode(item, owner)),
      },
    ];
  }
  if (categoryId === "learnings") {
    const gaps = { tenantId, OR: [{ agentId: agent.id }, { agentId: null }] };
    const proposals = { tenantId, agentId: agent.id };
    return [
      {
        count: () => prisma.knowledgeGap.count({ where: gaps }),
        load: async (skip, take) => (await prisma.knowledgeGap.findMany({ where: gaps, orderBy: [{ answeredAt: "desc" }, { askedCount: "desc" }, { id: "asc" }], skip, take })).map((gap) => gapNode(gap, owner)),
      },
      {
        count: () => prisma.agentChangeProposal.count({ where: proposals }),
        load: async (skip, take) => (await prisma.agentChangeProposal.findMany({ where: proposals, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip, take })).map((proposal) => proposalNode(proposal, owner)),
      },
    ];
  }
  if (categoryId === "evolution") {
    const where = auditWhere(tenantId, agent.id);
    return [{
      count: () => prisma.auditLog.count({ where }),
      load: async (skip, take) => (await prisma.auditLog.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip, take, select: { id: true, event: true, actorEmail: true, actorRole: true, createdAt: true } })).map((log) => auditNode({ ...log, label: eventLabel(log.event) }, owner)),
    }];
  }
  return [];
}

/** Completa a primeira lista e só então passa para a segunda. */
export function planPage(loaded: LoadedCounts, totals: readonly number[]): Array<{ source: number; skip: number; take: number }> {
  const plan: Array<{ source: number; skip: number; take: number }> = [];
  let room = CATEGORY_PAGE_SIZE;
  [loaded.first, loaded.second].forEach((skip, source) => {
    const take = Math.min(room, Math.max(0, (totals[source] ?? 0) - skip));
    if (take > 0) plan.push({ source, skip, take });
    room -= take;
  });
  return plan;
}

/** Próximos itens de uma parte do agente. */
export async function loadCategoryNodesPage(agentId: string, params: { categoryId: NeuralCategoryId; loaded: LoadedCounts }): Promise<CategoryNodesPage | null> {
  return systemScope("admin: mais itens do mapa do agente", async () => {
    const agent = await prisma.agent.findFirst({ where: { id: agentId, archived: false }, select: { id: true, tenantId: true, tenant: { select: { name: true } } } });
    if (!agent) return null;
    const sources = sourcesOf(params.categoryId, { id: agent.id, tenantId: agent.tenantId, tenantName: agent.tenant.name });
    const totals = await Promise.all(sources.map((source) => source.count()));
    const nodes = (await Promise.all(planPage(params.loaded, totals).map(({ source, skip, take }) => sources[source].load(skip, take)))).flat();
    const total = totals.reduce((sum, count) => sum + count, 0);
    return { categoryId: params.categoryId, nodes, edges: nodes.map(hierarchyEdge), total, hasMore: params.loaded.first + params.loaded.second + nodes.length < total };
  });
}
