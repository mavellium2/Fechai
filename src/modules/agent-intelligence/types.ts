export type NeuralCategoryId =
  | "core"
  | "personality"
  | "knowledge"
  | "objectives"
  | "rules"
  | "integrations"
  | "tools"
  | "flows"
  | "memories"
  | "learnings"
  | "company_knowledge"
  | "sources"
  | "evolution"
  | "relationships";

export type PrivacyScope = "reusable" | "company_private" | "system_config";

export type NeuralCategoryMeta = {
  id: NeuralCategoryId;
  label: string;
  shortLabel: string;
  description: string;
  defaultScope: PrivacyScope;
};

export const NEURAL_CATEGORIES: readonly NeuralCategoryMeta[] = [
  {
    id: "core",
    label: "Inteligência central",
    shortLabel: "Núcleo",
    description: "Quem é o agente e se ele está ligado.",
    defaultScope: "system_config",
  },
  {
    id: "personality",
    label: "Personalidade e comportamento",
    shortLabel: "Personalidade",
    description: "Tom de voz, jeito de escrever, áudio e quando parar.",
    defaultScope: "reusable",
  },
  {
    id: "objectives",
    label: "Objetivos e instruções",
    shortLabel: "Objetivos",
    description: "O que o agente busca em cada conversa e as instruções completas.",
    defaultScope: "reusable",
  },
  {
    id: "rules",
    label: "Regras de negócio",
    shortLabel: "Regras",
    description: "O que ele evita, o que pergunta, recessos e região atendida.",
    defaultScope: "reusable",
  },
  {
    id: "knowledge",
    label: "Base de conhecimento",
    shortLabel: "Conhecimento",
    description: "Documentos e perguntas que ele consulta para responder.",
    defaultScope: "company_private",
  },
  {
    id: "sources",
    label: "Documentos e fontes",
    shortLabel: "Fontes",
    description: "Arquivos, sites e materiais de onde veio o conhecimento.",
    defaultScope: "company_private",
  },
  {
    id: "tools",
    label: "Habilidades",
    shortLabel: "Habilidades",
    description: "O que ele sabe fazer, como agendar ou passar para uma pessoa.",
    defaultScope: "reusable",
  },
  {
    id: "flows",
    label: "Automações",
    shortLabel: "Automações",
    description: "Mensagens de retorno, lembretes, aniversário, faltas e campanhas.",
    defaultScope: "reusable",
  },
  {
    id: "integrations",
    label: "Integrações",
    shortLabel: "Integrações",
    description: "WhatsApp, agendas e sistemas conectados. Senhas nunca aparecem.",
    defaultScope: "company_private",
  },
  {
    id: "memories",
    label: "Memórias",
    shortLabel: "Memórias",
    description: "O que ele guardou das conversas com os contatos.",
    defaultScope: "company_private",
  },
  {
    id: "learnings",
    label: "Aprendizados",
    shortLabel: "Aprendizados",
    description: "Dúvidas respondidas, correções e avaliações dos contatos.",
    defaultScope: "company_private",
  },
  {
    id: "company_knowledge",
    label: "Dados da empresa",
    shortLabel: "Empresa",
    description: "Perfil e ficha preenchida no cadastro.",
    defaultScope: "company_private",
  },
  {
    id: "evolution",
    label: "Histórico de mudanças",
    shortLabel: "Histórico",
    description: "Alterações feitas no agente pelo painel.",
    defaultScope: "system_config",
  },
  {
    id: "relationships",
    label: "Outros agentes e unidades",
    shortLabel: "Outros agentes",
    description: "De onde foi copiado, cópias feitas, agentes e unidades da mesma empresa.",
    defaultScope: "system_config",
  },
] as const;

export const NEURAL_CATEGORY_BY_ID: Record<NeuralCategoryId, NeuralCategoryMeta> = Object.fromEntries(
  NEURAL_CATEGORIES.map((category) => [category.id, category]),
) as Record<NeuralCategoryId, NeuralCategoryMeta>;

export type NeuralNodeKind = "core" | "category" | "item";

export type NeuralNode = {
  id: string;
  kind: NeuralNodeKind;
  categoryId: NeuralCategoryId;
  label: string;
  subtitle?: string;
  description?: string;
  privacyScope: PrivacyScope;
  clonable: boolean;
  clonableReason?: string;
  tenantId: string;
  tenantName: string;
  origin?: string;
  createdAt?: string | null;
  updatedAt?: string | null;
  usageCount?: number;
  confidence?: number | null;
  status?: string;
  entityType?: string;
  entityId?: string;
  totalChildren?: number;
  loadedChildren?: number;
  hasMoreChildren?: boolean;
  preview?: string;
  tags?: string[];
};

export type NeuralEdgeKind = "hierarchy" | "semantic" | "lineage" | "learning";

export type NeuralEdge = {
  id: string;
  source: string;
  target: string;
  kind: NeuralEdgeKind;
  label?: string;
};

export type NeuralDashboardMetrics = {
  totalKnowledge: number;
  reusableKnowledge: number;
  privateKnowledge: number;
  totalChunks: number;
  totalMemories: number;
  totalLearnings: number;
  openKnowledgeGaps: number;
  totalConnections: number;
  totalNodes: number;
  linkedCompanies: number;
  knowledgeSourcesCount: number;
  availableTools: number;
  activeTools: number;
  totalToolUsages: number;
  totalConversations: number;
  avgSatisfactionRating: number | null;
  satisfactionCount: number;
  recentLearnings: Array<{
    id: string;
    nodeId: string;
    title: string;
    origin: string;
    createdAt: string;
    privacyScope: PrivacyScope;
  }>;
  topUsedKnowledge: Array<{
    id: string;
    nodeId: string;
    title: string;
    retrievalCount: number;
    reusable: boolean;
  }>;
  categoryDistribution: Array<{
    categoryId: NeuralCategoryId;
    label: string;
    count: number;
  }>;
  evolutionSeries: EvolutionTimelinePoint[];
};

export type EvolutionTimelinePoint = {
  periodKey: string;
  label: string;
  knowledgeAdded: number;
  learningsConsolidated: number;
  configChanges: number;
  cumulativeKnowledge: number;
};

export type EvolutionEvent = {
  id: string;
  nodeId: string;
  categoryId: NeuralCategoryId;
  title: string;
  description: string;
  origin: string;
  actor: string | null;
  occurredAt: string;
  privacyScope: PrivacyScope;
};

export type LinkedCompanySummary = {
  tenantId: string;
  tenantName: string;
  relation: "owner" | "clone_source" | "clone_target";
  agentId: string;
  agentName: string;
  businessSegment: string | null;
};

/** Ficha técnica: o que está por trás das respostas. */
export type AgentTech = {
  model: string;
  /** `null` quando não há modelo de busca configurado no ambiente. */
  embeddingModel: string | null;
  embeddingDims: number;
  promptChars: number;
  promptVersions: number;
  chunks: number;
  /** Quantas vezes os documentos entraram em uma resposta. */
  retrievals: number;
  toolRuns: number;
  tools: { active: number; total: number };
  channels: { active: number; total: number };
  mcpTokens: number;
};

export type AgentIntelligenceGraph = {
  agent: {
    id: string;
    name: string;
    tenantId: string;
    tenantName: string;
    enabled: boolean;
    isPrimary: boolean;
    objective: string;
    createdAt: string;
    updatedAt: string;
    activeAiModel: string;
    clonedFromAgentId: string | null;
  };
  nodes: NeuralNode[];
  edges: NeuralEdge[];
  metrics: NeuralDashboardMetrics;
  tech: AgentTech;
  timeline: EvolutionEvent[];
  linkedCompanies: LinkedCompanySummary[];
  categoryTotals: Record<NeuralCategoryId, { total: number; loaded: number; hasMore: boolean }>;
  generatedAt: string;
};

export type CategoryNodesPage = {
  categoryId: NeuralCategoryId;
  nodes: NeuralNode[];
  edges: NeuralEdge[];
  total: number;
  hasMore: boolean;
};

export type AgentItemSearch = {
  nodes: NeuralNode[];
  edges: NeuralEdge[];
  /** Achou mais do que cabe: vale refinar a busca. */
  capped: boolean;
};

export type NeuralNodeDetail = {
  id: string;
  title: string;
  categoryId: NeuralCategoryId;
  description: string;
  fullContent: string;
  origin: string;
  privacyScope: PrivacyScope;
  clonable: boolean;
  clonableReason: string;
  tenantId: string;
  tenantName: string;
  createdAt: string | null;
  updatedAt: string | null;
  usageCount: number | null;
  usageLabel: string | null;
  confidence: number | null;
  impactSummary: string | null;
  metadata: Array<{ label: string; value: string }>;
  examples: Array<{ title: string; snippet: string; date?: string | null }>;
  changeHistory: Array<{ id: string; label: string; actor: string | null; occurredAt: string; summary?: string }>;
  canToggleReusable?: boolean;
  reusableDocumentId?: string;
  isReusable?: boolean;
  reusableBlockReason?: string;
};

export type LearningKind = "open" | "answered" | "taught" | "fixes" | "profile";

export type LearningEntry = {
  id: string;
  nodeId: string;
  kind: LearningKind;
  title: string;
  detail: string;
  /** De onde veio, em poucas palavras. */
  source: string;
  /** Quantas vezes perguntaram. Só existe para dúvida de contato. */
  askedCount: number | null;
  examples: string[];
  at: string;
};

type LabelCount = { label: string; count: number };

export type CompanyLearningPage = { learnings: LearningEntry[]; nextOffset: number | null };

export type CompanyLearningSnapshot = CompanyLearningPage & {
  tenant: { id: string; name: string; isOwnerTenant: boolean };
  /** Totais de tudo o que existe, não só do que está na página. */
  counts: Record<LearningKind, number>;
  conversationsAnalyzed: number;
  patterns: {
    topProcedures: LabelCount[];
    topCities: LabelCount[];
    topFirstQuestions: LabelCount[];
    topLossReasons: LabelCount[];
    praiseTopics: LabelCount[];
    improvementTopics: LabelCount[];
  };
};

export type AdminAgentFleetItem = {
  id: string;
  tenantId: string;
  name: string;
  tenantName: string;
  tenantSegment: string | null;
  tenantPlanKey: string;
  tenantAgentLimit: number;
  tenantStatus: string;
  primary: boolean;
  enabled: boolean;
  objective: string;
  createdAt: string;
  updatedAt: string;
  clonedFromAgentId: string | null;
  counts: {
    documents: number;
    reusableDocuments: number;
    activeActions: number;
    totalActions: number;
    variables: number;
    conversations: number;
    answeredGaps: number;
    openGaps: number;
    clonesOut: number;
  };
};

export type AdminDestinationTenant = {
  id: string;
  label: string;
  status: string;
  planKey: string;
  used: number;
  limit: number;
  maxActiveActions: number;
};

export type AdminCloneHistoryItem = {
  id: string;
  sourceAgentId: string | null;
  sourceAgentName: string;
  sourceTenantName: string;
  targetAgentId: string | null;
  targetAgentName: string;
  destinationTenantName: string;
  selectedCategories: string[];
  documentsCloned: number;
  warningsCount: number;
  actorEmail: string | null;
  createdAt: string;
};

export type AdminAgentHubData = {
  agents: AdminAgentFleetItem[];
  destinations: AdminDestinationTenant[];
  recentClones: AdminCloneHistoryItem[];
  segments: string[];
  kpis: {
    totalAgents: number;
    activeAgents: number;
    companiesWithAgents: number;
    totalKnowledgeDocs: number;
    reusableKnowledgeDocs: number;
    totalConsolidatedLearnings: number;
    totalClonesRecorded: number;
  };
};
