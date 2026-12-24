import type { VariableDefinition } from "@/modules/crm/variable-definitions";

export type AgentRawSnapshot = {
  agent: {
    id: string;
    name: string;
    tenantId: string;
    tenantName: string;
    tenantSegment: string | null;
    enabled: boolean;
    isPrimary: boolean;
    systemPrompt: string;
    objective: string;
    personaDraft: unknown;
    variableDefinitions: VariableDefinition[];
    birthdayReminderConfig: unknown;
    noShowConfig: unknown;
    listenAudio: boolean;
    stopOnEmoji: boolean;
    speakReplies: boolean;
    voiceId: string | null;
    voiceLabel: string | null;
    voiceSource: string | null;
    voiceStyle: string;
    voicePrompt: string;
    speechBlocklist: string;
    clonedFromAgentId: string | null;
    createdAt: Date;
    updatedAt: Date;
  };
  activeAiModel: string;
  embedding: { model: string | null; dims: number };
  promptVersionsCount: number;
  /** Soma de todos os documentos, não só dos que cabem no mapa. */
  totalRetrievals: number;
  actions: Array<{
    id: string;
    key: string;
    enabled: boolean;
    config: unknown;
    usageCount: number;
    lastUsedAt: Date | null;
  }>;
  documents: Array<{
    id: string;
    title: string;
    content: string;
    status: string;
    fileUrl: string | null;
    fileName: string | null;
    reusable: boolean;
    sourceKind: string;
    retrievalCount: number;
    lastRetrievedAt: Date | null;
    chunkCount: number;
    createdAt: Date;
  }>;
  totalDocumentsCount: number;
  reusableDocumentsCount: number;
  totalChunksCount: number;
  knowledgeItems: Array<{
    id: string;
    question: string;
    answer: string;
    origin: string;
    active: boolean;
    createdAt: Date;
  }>;
  totalKnowledgeItemsCount: number;
  onboardingSources: Array<{
    id: string;
    kind: string;
    name: string;
    status: string;
    extracted: unknown;
    createdAt: Date;
  }>;
  knowledgeGaps: Array<{
    id: string;
    question: string;
    status: string;
    askedCount: number;
    answer: string | null;
    answeredByRole: string | null;
    answeredByLabel: string | null;
    documentId: string | null;
    firstAskedAt: Date;
    answeredAt: Date | null;
  }>;
  /** Inclui as dispensadas, que também estão na lista paginada. */
  totalGapsCount: number;
  openGapsCount: number;
  answeredGapsCount: number;
  proposals: Array<{
    id: string;
    status: string;
    reason: string;
    decidedByEmail: string | null;
    createdAt: Date;
    appliedAt: Date | null;
  }>;
  totalProposalsCount: number;
  appliedProposalsCount: number;
  /** Documentos que campanhas encerradas deixaram no agente. */
  campaignDocsCount: number;
  campaigns: Array<{
    id: string;
    name: string;
    objective: string | null;
    baseAgentId: string | null;
    agentId: string | null;
    mergedDocIds: string[];
    startsAt: Date | null;
    endsAt: Date | null;
    createdAt: Date;
  }>;
  integrations: {
    whatsapp: Array<{ id: string; provider: string; status: string; agentReplies: boolean; unitName: string | null }>;
    google: { syncEnabled: boolean; calendarId: string; updatedAt: Date } | null;
    clinicorp: { syncEnabled: boolean; checkAvailability: boolean; categoryDescription: string | null; lastSyncAt: Date | null } | null;
    icloud: { syncEnabled: boolean; checkAvailability: boolean; calendarName: string | null; lastSyncAt: Date | null } | null;
    bitrix: { enabled: boolean; syncLeads: boolean; syncAppointments: boolean; lastSyncAt: Date | null } | null;
    widgetEnabled: boolean;
    activeMcpTokens: number;
  };
  memories: {
    totalConversations: number;
    summarizedConversations: number;
    variableUsageByKey: Array<{ key: string; filledCount: number; editedCount: number }>;
    insightsCount: number;
  };
  satisfaction: {
    total: number;
    avgRating: number | null;
  };
  companyContext: {
    profile: {
      niche: string | null;
      specialties: string[];
      serviceModel: string | null;
      unitCount: number | null;
      updatedAt: Date;
    } | null;
    serviceArea: { baseCity: string; cities: string[]; updatedAt: Date } | null;
    handoffSla: { alertMinutes: number; escalateMinutes: number; autoReturnHours: number | null; updatedAt: Date } | null;
    surveySettings: { enabled: boolean; delayMinutes: number; updatedAt: Date } | null;
    agentProfile: {
      version: number;
      tone: string | null;
      goal: string | null;
      unconfirmedCount: number;
      manualCount: number;
      updatedAt: Date;
    } | null;
    profileChanges: Array<{
      id: string;
      field: string;
      origin: string;
      confirmed: boolean;
      createdAt: Date;
    }>;
  };
  /** Datas de tudo o que aconteceu, não só do que coube no mapa: é o que o gráfico por mês conta. */
  activityDates: { knowledge: Date[]; learnings: Date[]; changes: Date[] };
  totalAuditCount: number;
  auditEvents: Array<{
    id: string;
    event: string;
    label: string;
    actorEmail: string | null;
    actorRole: string;
    targetType: string | null;
    targetLabel: string | null;
    createdAt: Date;
  }>;
  relationships: {
    clonedFrom: { id: string; name: string; tenantId: string; tenantName: string; segment: string | null } | null;
    clonesOut: Array<{
      recordId: string;
      targetAgentId: string | null;
      targetAgentName: string;
      destinationTenantId: string;
      destinationTenantName: string;
      destinationSegment: string | null;
      selectedCategories: string[];
      createdAt: Date;
    }>;
    siblingAgents: Array<{ id: string; name: string; enabled: boolean; isPrimary: boolean }>;
    units: Array<{ id: string; name: string; isPrimary: boolean; active: boolean }>;
  };
};
