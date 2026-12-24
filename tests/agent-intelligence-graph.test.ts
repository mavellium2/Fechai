import { describe, expect, it } from "vitest";
import { buildIntelligenceGraph } from "@/modules/agent-intelligence/graph-builder";
import type { AgentRawSnapshot } from "@/modules/agent-intelligence/graph-snapshot";
import { NEURAL_CATEGORIES } from "@/modules/agent-intelligence/types";
import { layoutMap } from "@/app/(admin)/admin/agentes/_components/neural-map/map-layout";

function makeSnapshot(overrides?: Partial<AgentRawSnapshot>): AgentRawSnapshot {
  const baseDate = new Date("2026-06-15T12:00:00.000Z");
  return {
    agent: {
      id: "ag-1",
      name: "Rhyan",
      tenantId: "t-1",
      tenantName: "Ademicon",
      tenantSegment: "consórcios",
      enabled: true,
      isPrimary: true,
      systemPrompt: "Atenda leads com clareza e empatia.",
      objective: "Qualificar e agendar consultoria",
      personaDraft: {
        agentName: "Rhyan",
        businessName: "Ademicon",
        sector: "Consórcios",
        tone: "consultivo",
        writingStyle: "objetivo",
        offer: "Cartas de crédito",
        avoid: "Nunca prometer contemplação\nNunca pedir senha",
        objective: "Agendar consultoria",
      },
      variableDefinitions: [{ key: "objetivo_carta", description: "Imóvel ou veículo" }],
      birthdayReminderConfig: { enabled: true, dayOffset: 0, sendTime: "09:00", discount: "", text: "Parabéns!", metaTemplate: null, metaConsentConfirmed: false, metaParameters: [] },
      noShowConfig: null,
      listenAudio: true,
      stopOnEmoji: true,
      speakReplies: false,
      voiceId: null,
      voiceLabel: null,
      voiceSource: null,
      voiceStyle: "neutra",
      voicePrompt: "",
      speechBlocklist: "",
      clonedFromAgentId: "ag-origin",
      createdAt: new Date("2026-05-01T10:00:00.000Z"),
      updatedAt: baseDate,
    },
    activeAiModel: "gemini-2.5-flash",
    embedding: { model: "gemini-embedding-001", dims: 1536 },
    promptVersionsCount: 3,
    totalRetrievals: 812,
    actions: [
      { id: "act-1", key: "schedule_meeting", enabled: true, config: { durationMinutes: 30 }, usageCount: 14, lastUsedAt: baseDate },
      { id: "act-2", key: "follow_up", enabled: true, config: { noReply: { enabled: true, steps: [{ delayMinutes: 60, message: "Oi!" }] }, declined: { enabled: false, steps: [] }, window: { startHour: 8, endHour: 20 } }, usageCount: 9, lastUsedAt: baseDate },
      { id: "act-3", key: "handoff_human", enabled: true, config: {}, usageCount: 4, lastUsedAt: baseDate },
    ],
    documents: [
      {
        id: "doc-reus",
        title: "Guia Geral de Consórcio",
        content: "Texto reutilizável.",
        status: "ready",
        fileUrl: null,
        fileName: null,
        reusable: true,
        sourceKind: "manual",
        retrievalCount: 18,
        lastRetrievedAt: baseDate,
        chunkCount: 4,
        createdAt: new Date("2026-05-10T10:00:00.000Z"),
      },
      {
        id: "doc-gap",
        title: "Pergunta respondida: taxa administrativa",
        content: "Taxa vigente para esta filial.",
        status: "ready",
        fileUrl: null,
        fileName: null,
        reusable: false,
        sourceKind: "knowledge_gap",
        retrievalCount: 7,
        lastRetrievedAt: baseDate,
        chunkCount: 2,
        createdAt: new Date("2026-06-05T10:00:00.000Z"),
      },
    ],
    totalDocumentsCount: 2,
    reusableDocumentsCount: 1,
    totalChunksCount: 6,
    knowledgeItems: [],
    totalKnowledgeItemsCount: 0,
    onboardingSources: [
      { id: "src-1", kind: "website", name: "https://ademicon.com.br", status: "done", extracted: null, createdAt: baseDate },
    ],
    knowledgeGaps: [
      {
        id: "gap-1",
        question: "Qual a taxa administrativa?",
        status: "answered",
        askedCount: 5,
        answer: "Depende do grupo.",
        answeredByRole: "tenant",
        answeredByLabel: "Gestor",
        documentId: "doc-gap",
        firstAskedAt: new Date("2026-06-01T10:00:00.000Z"),
        answeredAt: new Date("2026-06-05T10:00:00.000Z"),
      },
    ],
    totalGapsCount: 1,
    openGapsCount: 0,
    answeredGapsCount: 1,
    proposals: [
      {
        id: "prop-1",
        status: "applied",
        reason: "Refinar abordagem inicial",
        decidedByEmail: "admin@fechai.com",
        createdAt: new Date("2026-06-10T10:00:00.000Z"),
        appliedAt: new Date("2026-06-11T10:00:00.000Z"),
      },
    ],
    totalProposalsCount: 1,
    appliedProposalsCount: 1,
    campaignDocsCount: 0,
    campaigns: [],
    integrations: {
      whatsapp: [{ id: "wa-1", provider: "meta", status: "connected", agentReplies: true, unitName: "Matriz" }],
      google: { syncEnabled: true, calendarId: "primary", updatedAt: baseDate },
      clinicorp: null,
      icloud: null,
      bitrix: null,
      widgetEnabled: true,
      activeMcpTokens: 1,
    },
    memories: {
      totalConversations: 42,
      summarizedConversations: 28,
      variableUsageByKey: [{ key: "objetivo_carta", filledCount: 19, editedCount: 2 }],
      insightsCount: 30,
    },
    satisfaction: {
      total: 10,
      avgRating: 4.8,
    },
    companyContext: {
      profile: { niche: "Consórcios", specialties: ["Imóveis", "Veículos"], serviceModel: "Híbrido", unitCount: 2, updatedAt: baseDate },
      serviceArea: { baseCity: "Curitiba", cities: ["Curitiba", "Londrina"], updatedAt: baseDate },
      handoffSla: { alertMinutes: 15, escalateMinutes: 30, autoReturnHours: 4, updatedAt: baseDate },
      surveySettings: { enabled: true, delayMinutes: 30, updatedAt: baseDate },
      agentProfile: { version: 3, tone: "consultivo", goal: "Agendar", unconfirmedCount: 0, manualCount: 2, updatedAt: baseDate },
      profileChanges: [],
    },
    totalAuditCount: 1,
    auditEvents: [
      { id: "aud-1", event: "agent.prompt_updated", label: "Prompt atualizado", actorEmail: "gestor@ademicon.com", actorRole: "tenant", targetType: "agent", targetLabel: "Rhyan", createdAt: new Date("2026-06-12T10:00:00.000Z") },
    ],
    relationships: {
      clonedFrom: { id: "ag-origin", name: "Base Comercial", tenantId: "t-origin", tenantName: "Template Corp", segment: "vendas" },
      clonesOut: [
        {
          recordId: "rec-out-1",
          targetAgentId: "ag-child",
          targetAgentName: "Rhyan Educa",
          destinationTenantId: "t-dest",
          destinationTenantName: "EducaTech",
          destinationSegment: "educação",
          selectedCategories: ["prompts", "rules"],
          createdAt: baseDate,
        },
      ],
      siblingAgents: [],
      units: [{ id: "u-1", name: "Matriz", isPrimary: true, active: true }],
    },
    activityDates: { knowledge: [new Date("2026-04-10T12:00:00.000Z")], learnings: [baseDate], changes: [baseDate, baseDate] },
    ...overrides,
  };
}

describe("construção do grafo neural de inteligência (buildIntelligenceGraph)", () => {
  it("monta núcleo, todas as 14 categorias, arestas semânticas reais e separação de privacidade", () => {
    const graph = buildIntelligenceGraph(makeSnapshot());

    expect(graph.nodes.find((n) => n.id === "core:ag-1")).toBeTruthy();
    for (const cat of NEURAL_CATEGORIES) {
      expect(graph.nodes.find((n) => n.id === `cat:${cat.id}`)).toBeTruthy();
    }

    // Separação explícita entre reutilizável e privado
    const reusableDoc = graph.nodes.find((n) => n.id === "item:knowledge:doc:doc-reus");
    const privateDoc = graph.nodes.find((n) => n.id === "item:knowledge:doc:doc-gap");
    const gapNode = graph.nodes.find((n) => n.id === "item:learnings:gap:gap-1");
    expect(reusableDoc).toMatchObject({ privacyScope: "reusable", clonable: true });
    expect(privateDoc).toMatchObject({ privacyScope: "company_private", clonable: false });
    expect(gapNode).toMatchObject({ privacyScope: "company_private", clonable: false });

    // Arestas semânticas cruzadas
    expect(graph.edges.some((e) => e.source === "item:learnings:gap:gap-1" && e.target === "item:knowledge:doc:doc-gap")).toBe(true);
    expect(graph.edges.some((e) => e.source === "item:tools:follow_up" && e.target === "item:flows:followup")).toBe(true);
    expect(graph.edges.some((e) => e.source === "item:tools:schedule_meeting" && e.target === "item:integrations:google")).toBe(true);
    expect(graph.edges.some((e) => e.source === "item:rules:var:objetivo_carta" && e.target === "item:memories:var:objetivo_carta")).toBe(true);
    expect(graph.edges.some((e) => e.source === "item:learnings:proposal:prop-1" && e.target === "item:objectives:prompt")).toBe(true);

    // Empresas vinculadas (dona + origem + clone)
    expect(graph.linkedCompanies.map((c) => c.relation)).toEqual(["owner", "clone_source", "clone_target"]);

    // Métricas reais e evolução acumulada
    expect(graph.metrics.totalKnowledge).toBe(2);
    expect(graph.metrics.reusableKnowledge).toBe(1);
    expect(graph.metrics.privateKnowledge).toBe(1);
    expect(graph.metrics.totalToolUsages).toBe(27);
    expect(graph.metrics.topUsedKnowledge[0]).toMatchObject({ id: "doc-reus", retrievalCount: 18 });
    expect(graph.metrics.evolutionSeries.length).toBeGreaterThanOrEqual(2);
    expect(graph.metrics.evolutionSeries.at(-1)!.cumulativeKnowledge).toBeGreaterThan(0);
  });

  it("não inventa métricas de uso ou satisfação quando não há registros reais", () => {
    const empty = makeSnapshot({
      documents: [
        {
          id: "doc-0",
          title: "Doc sem uso",
          content: "Texto.",
          status: "ready",
          fileUrl: null,
          fileName: null,
          reusable: false,
          sourceKind: "manual",
          retrievalCount: 0,
          lastRetrievedAt: null,
          chunkCount: 1,
          createdAt: new Date("2026-06-01T00:00:00.000Z"),
        },
      ],
      totalDocumentsCount: 1,
      reusableDocumentsCount: 0,
      satisfaction: { total: 0, avgRating: null },
    });

    const graph = buildIntelligenceGraph(empty);
    expect(graph.metrics.topUsedKnowledge).toEqual([]);
    expect(graph.metrics.avgSatisfactionRating).toBeNull();
    expect(graph.metrics.satisfactionCount).toBe(0);
  });
});

describe("totais do agente com meses de uso", () => {
  it("mostra o total do banco, não o que coube no mapa", () => {
    const graph = buildIntelligenceGraph(makeSnapshot({ totalDocumentsCount: 140, totalKnowledgeItemsCount: 60, totalGapsCount: 420, answeredGapsCount: 300, openGapsCount: 90, totalProposalsCount: 25, appliedProposalsCount: 18, campaignDocsCount: 4, totalAuditCount: 900 }));
    expect(graph.metrics.totalKnowledge).toBe(200);
    expect(graph.metrics.totalLearnings).toBe(300 + 60 + 18 + 4);
    expect(graph.categoryTotals.knowledge).toMatchObject({ total: 200, loaded: 2, hasMore: true });
    // As 420 dúvidas incluem as dispensadas, mais 25 propostas e o item de satisfação.
    expect(graph.categoryTotals.learnings.total).toBe(446);
    expect(graph.categoryTotals.evolution).toMatchObject({ total: 900, hasMore: true });
  });

  it("monta a ficha técnica com o total do banco e conta só conexão que funciona", () => {
    const { tech, nodes } = buildIntelligenceGraph(makeSnapshot());
    expect(tech).toMatchObject({ model: "gemini-2.5-flash", embeddingModel: "gemini-embedding-001", embeddingDims: 1536, promptVersions: 3, retrievals: 812, toolRuns: 27 });
    const channels = nodes.filter((node) => node.kind === "item" && node.categoryId === "integrations");
    expect(tech.channels).toEqual({ active: channels.filter((node) => node.status === "connected").length, total: channels.length });
  });

  it("põe todas as partes do agente no mapa", () => {
    const layout = layoutMap(buildIntelligenceGraph(makeSnapshot()).nodes, "rede");
    expect(layout.hubs.map((hub) => hub.categoryId).sort()).toEqual(NEURAL_CATEGORIES.map((category) => category.id).sort());
  });
});
