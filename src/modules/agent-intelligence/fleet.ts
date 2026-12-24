import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { planOf } from "@/modules/billing/plans";
import { parseVariableDefinitions } from "@/modules/crm/variables";
import { RECESSES_KEY } from "@/modules/agent-engine/recesses";
import type {
  AdminAgentFleetItem,
  AdminAgentHubData,
  AdminCloneHistoryItem,
  AdminDestinationTenant,
} from "./types";

function extractDocumentsCloned(summary: unknown): number {
  if (!summary || typeof summary !== "object") return 0;
  const val = (summary as Record<string, unknown>).documentsCloned;
  return typeof val === "number" && Number.isFinite(val) ? val : 0;
}

async function queryFleetSources() {
  return Promise.all([
    prisma.tenant.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true, name: true, planKey: true, status: true, businessSegment: true,
        profile: { select: { niche: true } },
        agents: {
          where: { archived: false },
          orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
          select: {
            id: true, name: true, enabled: true, isPrimary: true, objective: true,
            variableDefinitions: true, clonedFromAgentId: true, createdAt: true, updatedAt: true,
            actions: { where: { key: { not: RECESSES_KEY } }, select: { enabled: true } },
            knowledgeDocs: { select: { reusable: true, sourceKind: true, fileUrl: true } },
            _count: { select: { conversations: { where: { isTest: false } }, clonesCreatedFrom: true } },
          },
        },
      },
    }),
    prisma.agentCloneRecord.findMany({
      orderBy: { createdAt: "desc" }, take: 12,
      select: {
        id: true, sourceAgentId: true, sourceAgentName: true, sourceTenantName: true,
        targetAgentId: true, targetAgentName: true, selectedCategories: true,
        selectedSummary: true, warnings: true, actorEmail: true, createdAt: true,
        tenant: { select: { name: true } },
      },
    }),
    prisma.agentCloneRecord.count(),
    prisma.knowledgeGap.groupBy({
      by: ["agentId", "status"],
      where: { agentId: { not: null }, status: { in: ["open", "answered"] } },
      _count: { _all: true },
    }),
  ]);
}

function mapGapMaps(gapCounts: Array<{ agentId: string | null; status: string; _count: { _all: number } }>) {
  const answeredByAgent = new Map<string, number>();
  const openByAgent = new Map<string, number>();
  for (const row of gapCounts) {
    if (!row.agentId) continue;
    if (row.status === "answered") answeredByAgent.set(row.agentId, row._count._all);
    if (row.status === "open") openByAgent.set(row.agentId, row._count._all);
  }
  return { answeredByAgent, openByAgent };
}

/** Carrega frota de agentes, empresas destino, KPIs e histórico de clonagens para `/admin/agentes`. */
export async function loadAdminAgentHubData(): Promise<AdminAgentHubData> {
  return systemScope("admin: painel central de agentes", async () => {
    const [tenants, recentCloneRows, totalClonesRecorded, gapCounts] = await queryFleetSources();
    const { answeredByAgent, openByAgent } = mapGapMaps(gapCounts);

    const agents: AdminAgentFleetItem[] = [];
    const destinations: AdminDestinationTenant[] = [];
    const segmentSet = new Set<string>();
    let totalKnowledgeDocs = 0;
    let reusableKnowledgeDocs = 0;
    let totalConsolidatedLearnings = 0;

    for (const tenant of tenants) {
      const plan = planOf(tenant.planKey);
      const tenantSegment = tenant.businessSegment?.trim() || tenant.profile?.niche?.trim() || null;
      if (tenantSegment && tenant.agents.length > 0) segmentSet.add(tenantSegment);
      destinations.push({
        id: tenant.id, label: tenant.name, status: tenant.status, planKey: tenant.planKey,
        used: tenant.agents.length, limit: plan.maxAgents, maxActiveActions: plan.maxActiveActions,
      });

      for (const agent of tenant.agents) {
        const docsCount = agent.knowledgeDocs.length;
        const reusableCount = agent.knowledgeDocs.filter((doc) => doc.reusable && doc.sourceKind !== "knowledge_gap" && !doc.fileUrl).length;
        const answeredGaps = answeredByAgent.get(agent.id) ?? 0;
        totalKnowledgeDocs += docsCount;
        reusableKnowledgeDocs += reusableCount;
        totalConsolidatedLearnings += answeredGaps;

        agents.push({
          id: agent.id, tenantId: tenant.id, name: agent.name, tenantName: tenant.name,
          tenantSegment, tenantPlanKey: tenant.planKey, tenantAgentLimit: plan.maxAgents,
          tenantStatus: tenant.status, primary: agent.isPrimary, enabled: agent.enabled,
          objective: agent.objective, createdAt: agent.createdAt.toISOString(),
          updatedAt: agent.updatedAt.toISOString(), clonedFromAgentId: agent.clonedFromAgentId,
          counts: {
            documents: docsCount, reusableDocuments: reusableCount,
            activeActions: agent.actions.filter((a) => a.enabled).length, totalActions: agent.actions.length,
            variables: parseVariableDefinitions(agent.variableDefinitions).length,
            conversations: agent._count.conversations, answeredGaps,
            openGaps: openByAgent.get(agent.id) ?? 0, clonesOut: agent._count.clonesCreatedFrom,
          },
        });
      }
    }

    const recentClones: AdminCloneHistoryItem[] = recentCloneRows.map((row) => ({
      id: row.id, sourceAgentId: row.sourceAgentId, sourceAgentName: row.sourceAgentName,
      sourceTenantName: row.sourceTenantName, targetAgentId: row.targetAgentId,
      targetAgentName: row.targetAgentName, destinationTenantName: row.tenant.name,
      selectedCategories: row.selectedCategories, documentsCloned: extractDocumentsCloned(row.selectedSummary),
      warningsCount: row.warnings.length, actorEmail: row.actorEmail, createdAt: row.createdAt.toISOString(),
    }));

    return {
      agents, destinations, recentClones,
      segments: [...segmentSet].sort((a, b) => a.localeCompare(b, "pt-BR")),
      kpis: {
        totalAgents: agents.length, activeAgents: agents.filter((a) => a.enabled).length,
        companiesWithAgents: tenants.filter((t) => t.agents.length > 0).length,
        totalKnowledgeDocs, reusableKnowledgeDocs, totalConsolidatedLearnings, totalClonesRecorded,
      },
    };
  });
}
