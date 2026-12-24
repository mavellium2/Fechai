import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { EMBEDDING_DIMS, activeEmbeddingModel } from "@/modules/ai/embeddings";
import { eventLabel } from "@/modules/audit/events";
import { maskText } from "@/modules/knowledge-gaps/mask";
import { parseConversationVariables, parseVariableDefinitions } from "@/modules/crm/variables";
import { buildIntelligenceGraph } from "./graph-builder";
import type { AgentRawSnapshot } from "./graph-snapshot";
import type { AgentIntelligenceGraph } from "./types";

type VariableUsageRow = { key: string; filled: number; edited: number };

/** Conta no banco, sobre todas as conversas: ler cada uma aqui ficaria lento com meses de uso. */
async function loadVariableUsage(tenantId: string, agentId: string): Promise<AgentRawSnapshot["memories"]["variableUsageByKey"]> {
  const rows = await prisma.$queryRaw<VariableUsageRow[]>`
    SELECT v.key, count(*)::int AS filled, (count(*) FILTER (WHERE v.key = ANY(c."editedVariables")))::int AS edited
    FROM "Conversation" c
    CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(c.variables) = 'object' THEN c.variables ELSE '{}'::jsonb END) AS v(key, value)
    WHERE c."tenantId" = ${tenantId} AND c."agentId" = ${agentId} AND c."isTest" = false
      AND v.key <> 'numero' AND jsonb_typeof(v.value) = 'string' AND btrim(v.value #>> '{}') <> ''
    GROUP BY v.key ORDER BY filled DESC, v.key LIMIT 20`;
  // Mesma regra de nome que o resto do sistema usa para aceitar uma variável.
  return rows.filter((row) => row.key in parseConversationVariables({ [row.key]: "x" })).map((row) => ({ key: row.key, filledCount: row.filled, editedCount: row.edited }));
}

async function loadMemoryAndSatisfactionStats(tenantId: string, agentId: string): Promise<Pick<AgentRawSnapshot, "memories" | "satisfaction">> {
  const conversations = { tenantId, agentId, isTest: false };
  const [totalConversations, summarizedConversations, variableUsageByKey, insightsCount, ratings] = await Promise.all([
    prisma.conversation.count({ where: conversations }),
    prisma.conversation.count({ where: { ...conversations, summary: { not: null } } }),
    loadVariableUsage(tenantId, agentId),
    prisma.conversationInsight.count({ where: { tenantId, conversation: { agentId, isTest: false } } }),
    prisma.satisfactionSurvey.aggregate({ where: { tenantId, agentId, isTest: false, rating: { not: null } }, _count: { rating: true }, _avg: { rating: true } }),
  ]);
  return {
    memories: { totalConversations, summarizedConversations, variableUsageByKey, insightsCount },
    satisfaction: { total: ratings._count.rating, avgRating: ratings._avg.rating },
  };
}

async function loadAgentRelationships(tenantId: string, agentId: string, clonedFromAgentId: string | null) {
  const [clonedFrom, clonesOut, siblingAgents, units] = await Promise.all([
    clonedFromAgentId
      ? prisma.agent.findFirst({ where: { id: clonedFromAgentId }, select: { id: true, name: true, tenantId: true, tenant: { select: { name: true, businessSegment: true } } } })
      : Promise.resolve(null),
    prisma.agentCloneRecord.findMany({
      where: { sourceAgentId: agentId }, orderBy: { createdAt: "desc" }, take: 12,
      select: { id: true, targetAgentId: true, targetAgentName: true, selectedCategories: true, createdAt: true, tenant: { select: { id: true, name: true, businessSegment: true } } },
    }),
    prisma.agent.findMany({ where: { tenantId, id: { not: agentId }, archived: false }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], take: 10, select: { id: true, name: true, enabled: true, isPrimary: true } }),
    prisma.unit.findMany({ where: { tenantId, agentId, active: true }, select: { id: true, name: true, isPrimary: true, active: true } }),
  ]);

  return {
    clonedFrom: clonedFrom ? { id: clonedFrom.id, name: clonedFrom.name, tenantId: clonedFrom.tenantId, tenantName: clonedFrom.tenant.name, segment: clonedFrom.tenant.businessSegment } : null,
    clonesOut: clonesOut.map((c) => ({ recordId: c.id, targetAgentId: c.targetAgentId, targetAgentName: c.targetAgentName, destinationTenantId: c.tenant.id, destinationTenantName: c.tenant.name, destinationSegment: c.tenant.businessSegment, selectedCategories: c.selectedCategories, createdAt: c.createdAt })),
    siblingAgents, units,
  };
}

/** Abrir esta tela também gera registro. Sem tirá-lo, cada visita contaria como mudança no agente. */
export const auditWhere = (tenantId: string, agentId: string) => ({ tenantId, NOT: { event: "admin.agent_intelligence_viewed" }, OR: [{ targetType: "Agent", targetId: agentId }, { event: { startsWith: "agent." } }, { event: { startsWith: "knowledge." } }, { event: "admin.agent_replicated" }] });

/** Só as datas, sem limite de itens: contar o que está no mapa daria números menores que os reais. */
async function loadActivityDates(tenantId: string, agentId: string): Promise<AgentRawSnapshot["activityDates"]> {
  const [documents, gaps, proposals, audits] = await Promise.all([
    prisma.knowledgeDocument.findMany({ where: { tenantId, agentId }, select: { createdAt: true } }),
    prisma.knowledgeGap.findMany({ where: { tenantId, answeredAt: { not: null }, OR: [{ agentId }, { agentId: null }] }, select: { answeredAt: true } }),
    prisma.agentChangeProposal.findMany({ where: { tenantId, agentId, appliedAt: { not: null } }, select: { appliedAt: true } }),
    prisma.auditLog.findMany({ where: auditWhere(tenantId, agentId), select: { createdAt: true } }),
  ]);
  return {
    knowledge: documents.map((row) => row.createdAt),
    learnings: [...gaps.map((row) => row.answeredAt!), ...proposals.map((row) => row.appliedAt!)],
    changes: audits.map((row) => row.createdAt),
  };
}

async function loadCompanyContextAndAudit(tenantId: string, agentId: string) {
  const [profile, serviceArea, handoffSla, surveySettings, agentProfile, profileChanges, totalAuditCount, auditLogs] = await Promise.all([
    prisma.tenantProfile.findUnique({ where: { tenantId }, select: { niche: true, specialties: true, serviceModel: true, unitCount: true, updatedAt: true } }),
    prisma.tenantServiceArea.findUnique({ where: { tenantId }, select: { baseCity: true, cities: true, updatedAt: true } }),
    prisma.handoffSlaSettings.findUnique({ where: { tenantId }, select: { alertMinutes: true, escalateMinutes: true, autoReturnHours: true, updatedAt: true } }),
    prisma.satisfactionSurveySettings.findUnique({ where: { tenantId }, select: { enabled: true, delayMinutes: true, updatedAt: true } }),
    prisma.agentProfile.findUnique({ where: { tenantId }, select: { version: true, tone: true, goal: true, unconfirmed: true, manual: true, updatedAt: true } }),
    prisma.agentProfileChange.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" }, take: 15, select: { id: true, field: true, origin: true, confirmed: true, createdAt: true } }),
    prisma.auditLog.count({ where: auditWhere(tenantId, agentId) }),
    prisma.auditLog.findMany({
      where: auditWhere(tenantId, agentId),
      orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: 24,
      select: { id: true, event: true, actorEmail: true, actorRole: true, targetType: true, targetLabel: true, createdAt: true },
    }),
  ]);
  return {
    companyContext: {
      profile, serviceArea, handoffSla, surveySettings, profileChanges,
      agentProfile: agentProfile ? { version: agentProfile.version, tone: agentProfile.tone, goal: agentProfile.goal, unconfirmedCount: agentProfile.unconfirmed.length, manualCount: agentProfile.manual.length, updatedAt: agentProfile.updatedAt } : null,
    },
    totalAuditCount,
    auditEvents: auditLogs.map((a) => ({ ...a, label: eventLabel(a.event) })),
  };
}

/** Totais contados no banco: as listas do mapa trazem só os primeiros itens. */
async function loadLearningTotals(tenantId: string, agentId: string) {
  const gaps = { tenantId, OR: [{ agentId }, { agentId: null }] };
  const [totalDocumentsCount, reusableDocumentsCount, totalChunksCount, totalKnowledgeItemsCount, totalGapsCount, openGapsCount, answeredGapsCount, totalProposalsCount, appliedProposalsCount, campaigns] = await Promise.all([
    prisma.knowledgeDocument.count({ where: { tenantId, agentId } }),
    prisma.knowledgeDocument.count({ where: { tenantId, agentId, reusable: true, fileUrl: null, sourceKind: { not: "knowledge_gap" } } }),
    prisma.knowledgeChunk.count({ where: { tenantId, agentId } }),
    prisma.knowledgeItem.count({ where: { tenantId, active: true } }),
    prisma.knowledgeGap.count({ where: gaps }),
    prisma.knowledgeGap.count({ where: { ...gaps, status: "open" } }),
    prisma.knowledgeGap.count({ where: { ...gaps, status: "answered" } }),
    prisma.agentChangeProposal.count({ where: { tenantId, agentId } }),
    prisma.agentChangeProposal.count({ where: { tenantId, agentId, status: "applied" } }),
    prisma.campaign.findMany({ where: { tenantId, OR: [{ agentId }, { baseAgentId: agentId }] }, select: { mergedDocIds: true } }),
  ]);
  return {
    totalDocumentsCount, reusableDocumentsCount, totalChunksCount, totalKnowledgeItemsCount, totalGapsCount, openGapsCount, answeredGapsCount,
    totalProposalsCount, appliedProposalsCount, campaignDocsCount: campaigns.reduce((sum, campaign) => sum + campaign.mergedDocIds.length, 0),
  };
}

async function loadTechTotals(tenantId: string, agentId: string) {
  const [promptVersionsCount, retrievals] = await Promise.all([
    prisma.agentPromptVersion.count({ where: { tenantId, agentId } }),
    prisma.knowledgeDocument.aggregate({ where: { tenantId, agentId }, _sum: { retrievalCount: true } }),
  ]);
  return { promptVersionsCount, totalRetrievals: retrievals._sum.retrievalCount ?? 0, embedding: { model: activeEmbeddingModel(), dims: EMBEDDING_DIMS } };
}

async function loadKnowledgeAndLearningRows(tenantId: string, agentId: string) {
  const [totals, aiSetting, docs, knowledgeItems, onboardingSources, knowledgeGaps, proposals, campaigns] = await Promise.all([
    loadLearningTotals(tenantId, agentId),
    prisma.aiSetting.findUnique({ where: { id: "singleton" }, select: { modelId: true } }),
    prisma.knowledgeDocument.findMany({ where: { tenantId, agentId }, orderBy: [{ retrievalCount: "desc" }, { createdAt: "desc" }, { id: "asc" }], take: 24, select: { id: true, title: true, content: true, status: true, fileUrl: true, fileName: true, reusable: true, sourceKind: true, retrievalCount: true, lastRetrievedAt: true, createdAt: true, _count: { select: { chunks: true } } } }),
    prisma.knowledgeItem.findMany({ where: { tenantId, active: true }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: 12, select: { id: true, question: true, answer: true, origin: true, active: true, createdAt: true } }),
    prisma.onboardingSource.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" }, take: 12, select: { id: true, kind: true, name: true, status: true, extracted: true, createdAt: true } }),
    prisma.knowledgeGap.findMany({ where: { tenantId, OR: [{ agentId }, { agentId: null }] }, orderBy: [{ answeredAt: "desc" }, { askedCount: "desc" }, { id: "asc" }], take: 24, select: { id: true, question: true, status: true, askedCount: true, answer: true, answeredByRole: true, answeredByLabel: true, documentId: true, firstAskedAt: true, answeredAt: true } }),
    prisma.agentChangeProposal.findMany({ where: { tenantId, agentId }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: 10, select: { id: true, status: true, reason: true, decidedByEmail: true, createdAt: true, appliedAt: true } }),
    prisma.campaign.findMany({ where: { tenantId, archivedAt: null, OR: [{ agentId }, { baseAgentId: agentId }] }, orderBy: { createdAt: "desc" }, take: 10, select: { id: true, name: true, objective: true, baseAgentId: true, agentId: true, mergedDocIds: true, startsAt: true, endsAt: true, createdAt: true } }),
  ]);
  return {
    activeAiModel: aiSetting?.modelId ?? "padrão da plataforma",
    documents: docs.map((d) => ({ ...d, chunkCount: d._count.chunks })),
    ...totals,
    // A pergunta veio de um contato: sai do servidor já sem telefone, e-mail e documento.
    knowledgeItems, onboardingSources, knowledgeGaps: knowledgeGaps.map((gap) => ({ ...gap, question: maskText(gap.question) })), proposals, campaigns,
  };
}

/** Carrega o snapshot real do agente e devolve o grafo neural pronto para exploração. */
export async function loadAgentIntelligenceGraph(agentId: string): Promise<AgentIntelligenceGraph | null> {
  return systemScope("admin: mapa neural de inteligência do agente", async () => {
    const agent = await prisma.agent.findFirst({
      where: { id: agentId, archived: false },
      select: {
        id: true, name: true, tenantId: true, enabled: true, isPrimary: true,
        systemPrompt: true, objective: true, personaDraft: true, variableDefinitions: true,
        birthdayReminderConfig: true, noShowConfig: true, listenAudio: true, stopOnEmoji: true,
        speakReplies: true, voiceId: true, voiceLabel: true, voiceSource: true,
        voiceStyle: true, voicePrompt: true, speechBlocklist: true, clonedFromAgentId: true,
        createdAt: true, updatedAt: true,
        tenant: {
          select: {
            id: true, name: true, businessSegment: true, widgetEnabled: true,
            whatsappInstances: { select: { id: true, provider: true, status: true, agentReplies: true, unit: { select: { name: true } } } },
            calendar: { select: { syncEnabled: true, calendarId: true, updatedAt: true } },
            clinicorp: { select: { syncEnabled: true, checkAvailability: true, categoryDescription: true, lastSyncAt: true } },
            icloud: { select: { syncEnabled: true, checkAvailability: true, calendarName: true, lastSyncAt: true } },
            bitrix: { select: { enabled: true, syncLeads: true, syncAppointments: true, lastSyncAt: true } },
            _count: { select: { mcpTokens: { where: { revokedAt: null } } } },
          },
        },
        actions: { orderBy: { key: "asc" }, select: { id: true, key: true, enabled: true, config: true, usageCount: true, lastUsedAt: true } },
      },
    });
    if (!agent) return null;

    const [kbRows, tech, memAndSat, relationships, ctxAndAudit, activityDates] = await Promise.all([
      loadKnowledgeAndLearningRows(agent.tenantId, agent.id),
      loadTechTotals(agent.tenantId, agent.id),
      loadMemoryAndSatisfactionStats(agent.tenantId, agent.id),
      loadAgentRelationships(agent.tenantId, agent.id, agent.clonedFromAgentId),
      loadCompanyContextAndAudit(agent.tenantId, agent.id),
      loadActivityDates(agent.tenantId, agent.id),
    ]);

    const snapshot: AgentRawSnapshot = {
      agent: { ...agent, tenantName: agent.tenant.name, tenantSegment: agent.tenant.businessSegment, variableDefinitions: parseVariableDefinitions(agent.variableDefinitions) },
      actions: agent.actions,
      ...kbRows,
      ...tech,
      integrations: {
        whatsapp: agent.tenant.whatsappInstances.map((w) => ({ id: w.id, provider: w.provider, status: w.status, agentReplies: w.agentReplies, unitName: w.unit?.name ?? null })),
        google: agent.tenant.calendar, clinicorp: agent.tenant.clinicorp, icloud: agent.tenant.icloud,
        bitrix: agent.tenant.bitrix, widgetEnabled: agent.tenant.widgetEnabled, activeMcpTokens: agent.tenant._count.mcpTokens,
      },
      memories: memAndSat.memories,
      satisfaction: memAndSat.satisfaction,
      companyContext: ctxAndAudit.companyContext,
      totalAuditCount: ctxAndAudit.totalAuditCount,
      auditEvents: ctxAndAudit.auditEvents,
      relationships,
      activityDates,
    };

    return buildIntelligenceGraph(snapshot);
  });
}
