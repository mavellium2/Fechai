import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { documentNode, gapNode, hierarchyEdge, proposalNode, taughtNode } from "./node-builders";
import type { AgentItemSearch } from "./types";

const PER_LIST = 30;
export const MIN_SEARCH = 2;

/** Busca no que o mapa ainda não carregou: documentos, perguntas ensinadas, dúvidas e correções. */
export async function searchAgentItems(agentId: string, rawQuery: string): Promise<AgentItemSearch | null> {
  const query = rawQuery.trim().slice(0, 100);
  return systemScope("admin: busca nos itens do agente", async () => {
    const agent = await prisma.agent.findFirst({ where: { id: agentId, archived: false }, select: { id: true, tenantId: true, tenant: { select: { name: true } } } });
    if (!agent) return null;
    if (query.length < MIN_SEARCH) return { nodes: [], edges: [], capped: false };
    const { tenantId } = agent;
    const owner = { tenantId, tenantName: agent.tenant.name };
    const text = { contains: query, mode: "insensitive" as const };
    const take = PER_LIST + 1;
    const [docs, items, gaps, proposals, gapDocuments] = await Promise.all([
      prisma.knowledgeDocument.findMany({ where: { tenantId, agentId: agent.id, OR: [{ title: text }, { content: text }] }, orderBy: [{ retrievalCount: "desc" }, { id: "asc" }], take }),
      prisma.knowledgeItem.findMany({ where: { tenantId, active: true, OR: [{ question: text }, { answer: text }] }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take }),
      prisma.knowledgeGap.findMany({ where: { tenantId, AND: [{ OR: [{ agentId: agent.id }, { agentId: null }] }, { OR: [{ question: text }, { answer: text }] }] }, orderBy: [{ askedCount: "desc" }, { id: "asc" }], take }),
      prisma.agentChangeProposal.findMany({ where: { tenantId, agentId: agent.id, reason: text }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take }),
      prisma.knowledgeGap.findMany({ where: { tenantId, documentId: { not: null } }, select: { documentId: true } }),
    ]);
    const fromGaps = new Set(gapDocuments.flatMap((gap) => gap.documentId ?? []));
    const nodes = [
      ...docs.slice(0, PER_LIST).map((doc) => documentNode(doc, fromGaps, owner)),
      ...items.slice(0, PER_LIST).map((item) => taughtNode(item, owner)),
      ...gaps.slice(0, PER_LIST).map((gap) => gapNode(gap, owner)),
      ...proposals.slice(0, PER_LIST).map((proposal) => proposalNode(proposal, owner)),
    ];
    return { nodes, edges: nodes.map(hierarchyEdge), capped: [docs, items, gaps, proposals].some((list) => list.length > PER_LIST) };
  });
}
