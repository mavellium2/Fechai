import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { eventLabel } from "@/modules/audit/events";
import { ACTION_BY_KEY, type ActionKey } from "@/modules/agent-engine/actions";
import { parseFollowUpConfig, describeFollowUp, formatDelay } from "@/modules/follow-up/config";
import { parseScheduleConfig, describeSchedule } from "@/modules/scheduling/config";
import { parseHandoffConfig } from "@/modules/crm/handoff-config";
import { parseVariableDefinitions } from "@/modules/crm/variables";
import { maskName, maskText } from "@/modules/knowledge-gaps/mask";
import { DOCUMENT_SOURCE_LABEL, evaluateDocumentCloneEligibility } from "./clone-policy";
import { parsePersonaDraftSafe, splitPersonaRules } from "./clone-sanitizers";
import { times } from "./node-builders";
import { readableValues } from "./readable-values";
import { NEURAL_CATEGORY_BY_ID, type NeuralCategoryId, type NeuralNodeDetail } from "./types";

const DOCUMENT_STATUS: Record<string, string> = { ready: "Pronto", pending: "Na fila", failed: "Falhou", no_embeddings: "Sem busca por significado" };
const PROPOSAL_STATUS: Record<string, string> = { pending: "Aguardando revisão", stale: "Desatualizada", applied: "Aplicada", rejected: "Recusada", expired: "Expirada" };

async function loadDocumentDetail(tenantId: string, tenantName: string, agentId: string, docId: string): Promise<NeuralNodeDetail | null> {
  const [doc, linkedGap, history] = await Promise.all([
    prisma.knowledgeDocument.findFirst({ where: { id: docId, tenantId, agentId }, select: { id: true, title: true, content: true, status: true, fileUrl: true, fileName: true, reusable: true, sourceKind: true, retrievalCount: true, lastRetrievedAt: true, createdAt: true, _count: { select: { chunks: true } } } }),
    prisma.knowledgeGap.findFirst({ where: { tenantId, documentId: docId }, select: { id: true, question: true, askedCount: true } }),
    prisma.auditLog.findMany({ where: { tenantId, targetId: docId }, orderBy: { createdAt: "desc" }, take: 8, select: { id: true, event: true, actorEmail: true, createdAt: true } }),
  ]);
  if (!doc) return null;
  const gapIds = new Set(linkedGap ? [doc.id] : []);
  const check = evaluateDocumentCloneEligibility(doc, gapIds);
  const canPromote = evaluateDocumentCloneEligibility({ ...doc, reusable: true }, gapIds);
  return {
    id: `item:knowledge:doc:${doc.id}`, title: doc.title, categoryId: "knowledge",
    description: "Documento que o agente consulta para responder.", fullContent: doc.content,
    origin: DOCUMENT_SOURCE_LABEL[doc.sourceKind] ?? "Documento", privacyScope: check.eligible ? "reusable" : "company_private",
    clonable: check.eligible, clonableReason: check.eligible ? "Liberado para cópias em outras empresas." : check.reason,
    tenantId, tenantName, createdAt: doc.createdAt.toISOString(), updatedAt: doc.lastRetrievedAt?.toISOString() ?? null,
    usageCount: doc.retrievalCount, usageLabel: doc.retrievalCount > 0 ? `Usado ${times(doc.retrievalCount)} em conversas` : "Ainda não foi usado",
    confidence: null, impactSummary: linkedGap ? `Responde a uma dúvida que apareceu ${times(linkedGap.askedCount)}.` : null,
    metadata: [{ label: "Leitura pelo agente", value: DOCUMENT_STATUS[doc.status] ?? doc.status }, { label: "Tamanho", value: `${doc.content.length.toLocaleString("pt-BR")} caracteres` }, ...(doc.fileName ? [{ label: "Arquivo", value: doc.fileName }] : [])],
    examples: linkedGap ? [{ title: "Pergunta que originou este documento", snippet: maskText(linkedGap.question) }] : [],
    changeHistory: history.map((h) => ({ id: h.id, label: eventLabel(h.event), actor: h.actorEmail, occurredAt: h.createdAt.toISOString() })),
    canToggleReusable: canPromote.eligible, reusableDocumentId: doc.id, isReusable: doc.reusable,
    reusableBlockReason: canPromote.eligible ? undefined : canPromote.reason,
  };
}

async function loadGapDetail(tenantId: string, tenantName: string, gapId: string): Promise<NeuralNodeDetail | null> {
  const gap = await prisma.knowledgeGap.findFirst({
    where: { id: gapId, tenantId },
    select: { id: true, question: true, status: true, askedCount: true, answer: true, draftAnswer: true, answeredByRole: true, answeredByLabel: true, firstAskedAt: true, answeredAt: true, updatedAt: true, occurrences: { orderBy: { askedAt: "desc" }, take: 5, select: { id: true, question: true, askedAt: true, conversation: { select: { lead: { select: { name: true, phone: true } } } } } } },
  });
  if (!gap) return null;
  const names = gap.occurrences.map((o) => o.conversation.lead.name);
  const phones = gap.occurrences.map((o) => o.conversation.lead.phone);
  return {
    id: `item:learnings:gap:${gap.id}`, title: maskText(gap.question, { names, phones }), categoryId: "learnings",
    description: `Dúvida que apareceu ${times(gap.askedCount)} em conversas.`,
    fullContent: gap.answer || gap.draftAnswer || "Ainda sem resposta.",
    origin: gap.answeredByRole === "mavellium" ? "Mavellium" : gap.answeredByRole === "clinic" ? "Empresa" : "Fila de perguntas",
    privacyScope: "company_private", clonable: false,
    clonableReason: "Veio de dúvidas reais dos contatos desta empresa.",
    tenantId, tenantName, createdAt: gap.firstAskedAt.toISOString(), updatedAt: gap.updatedAt.toISOString(),
    usageCount: gap.askedCount, usageLabel: `Perguntado ${times(gap.askedCount)}`, confidence: null,
    impactSummary: gap.status === "answered" ? "O agente já sabe responder." : "O agente ainda não sabe responder.",
    metadata: [{ label: "Situação", value: gap.status === "answered" ? "Respondida" : gap.status === "dismissed" ? "Dispensada" : "Sem resposta" }, ...(gap.answeredByLabel ? [{ label: "Aprovado por", value: gap.answeredByLabel }] : [])],
    examples: gap.occurrences.map((occ) => ({ title: maskName(occ.conversation.lead.name), snippet: maskText(occ.question, { names, phones }), date: occ.askedAt.toISOString() })),
    changeHistory: gap.answeredAt ? [{ id: `ans:${gap.id}`, label: "Resposta aprovada", actor: gap.answeredByLabel, occurredAt: gap.answeredAt.toISOString() }] : [],
  };
}

async function loadEntityRecordDetail(tenantId: string, tenantName: string, nodeId: string): Promise<NeuralNodeDetail | null> {
  if (nodeId.startsWith("item:learnings:proposal:")) {
    const prop = await prisma.agentChangeProposal.findFirst({ where: { id: nodeId.slice("item:learnings:proposal:".length), tenantId } });
    if (!prop) return null;
    return {
      id: nodeId, title: "Correção no jeito de atender", categoryId: "learnings", description: prop.reason || "Proposta de ajuste do agente.",
      fullContent: readableValues(prop.after).join("\n\n") || "A proposta não guardou o texto novo.",
      origin: "Proposta revisada", privacyScope: "company_private", clonable: false, clonableReason: "Histórico de revisão da empresa.",
      tenantId, tenantName, createdAt: prop.createdAt.toISOString(), updatedAt: prop.appliedAt?.toISOString() ?? prop.decidedAt?.toISOString() ?? null,
      usageCount: null, usageLabel: null, confidence: null, impactSummary: prop.status === "applied" ? "Alteração aplicada ao agente." : null,
      metadata: [{ label: "Situação", value: PROPOSAL_STATUS[prop.status] ?? prop.status }, ...(prop.decidedByEmail ? [{ label: "Decidido por", value: prop.decidedByEmail }] : [])],
      examples: [], changeHistory: [],
    };
  }
  if (nodeId.startsWith("item:evolution:audit:")) {
    const log = await prisma.auditLog.findFirst({ where: { id: nodeId.slice("item:evolution:audit:".length), tenantId } });
    if (!log) return null;
    return {
      id: nodeId, title: eventLabel(log.event), categoryId: "evolution", description: "Mudança registrada no histórico do painel.",
      fullContent: [["Antes", log.before], ["Depois", log.after], ["Outros dados", log.meta]].map(([label, value]) => ({ label, lines: readableValues(value) }))
        .filter(({ lines }) => lines.length > 0).map(({ label, lines }) => `${label}\n${lines.join("\n")}`).join("\n\n"),
      origin: "Histórico do painel", privacyScope: "system_config", clonable: false, clonableReason: "Registro de rastreabilidade.",
      tenantId, tenantName, createdAt: log.createdAt.toISOString(), updatedAt: null, usageCount: null, usageLabel: null, confidence: null, impactSummary: null,
      metadata: [{ label: "Autor", value: log.actorEmail || log.actorRole }, { label: "Alvo", value: log.targetLabel || "Este agente" }],
      examples: [], changeHistory: [],
    };
  }
  if (nodeId.startsWith("item:sources:onboarding:")) {
    const src = await prisma.onboardingSource.findFirst({ where: { id: nodeId.slice("item:sources:onboarding:".length), tenantId } });
    if (!src) return null;
    return {
      id: nodeId, title: src.name, categoryId: "sources", description: "Material enviado no cadastro da conta.",
      fullContent: readableValues(src.extracted).join("\n") || "Nada foi lido deste material.",
      origin: "Cadastro da conta", privacyScope: "company_private", clonable: false, clonableReason: "Material exclusivo da empresa.",
      tenantId, tenantName, createdAt: src.createdAt.toISOString(), updatedAt: null, usageCount: null, usageLabel: null, confidence: null, impactSummary: null,
      metadata: [], examples: [], changeHistory: [],
    };
  }
  return null;
}

type InlineAgent = {
  id: string; name: string; tenantId: string; objective: string; systemPrompt: string;
  personaDraft: unknown; variableDefinitions: unknown; createdAt: Date; updatedAt: Date;
  actions: Array<{ key: string; enabled: boolean; config: unknown; usageCount: number; lastUsedAt: Date | null }>;
};

function buildToolNodeDetail(agent: InlineAgent, tenantName: string, nodeId: string): NeuralNodeDetail | null {
  const key = nodeId.slice("item:tools:".length);
  const def = ACTION_BY_KEY[key as ActionKey];
  const action = agent.actions.find((a) => a.key === key);
  if (!def || !action) return null;
  const summary = key === "schedule_meeting"
    ? describeSchedule(parseScheduleConfig(action.config))
    : key === "follow_up"
      ? describeFollowUp(parseFollowUpConfig(action.config))
      : key === "handoff_human"
        ? `Enquanto aguarda: ${parseHandoffConfig(action.config).whileWaiting === "pause" ? "pausa a IA" : "continua respondendo"}`
        : def.description;
  return {
    id: nodeId, title: def.label, categoryId: "tools", description: def.description,
    fullContent: `${def.description}\n\nConfiguração atual: ${summary}${def.outcome ? `\n\nO que muda: ${def.outcome}` : ""}`,
    origin: "Habilidades do Fechai", privacyScope: "reusable", clonable: true, clonableReason: "Pode ir em cópias. Dados da empresa são retirados.",
    tenantId: agent.tenantId, tenantName, createdAt: agent.createdAt.toISOString(),
    updatedAt: action.lastUsedAt?.toISOString() ?? agent.updatedAt.toISOString(),
    usageCount: action.usageCount, usageLabel: action.usageCount > 0 ? `Usada ${times(action.usageCount)} em conversas` : "Ainda não foi usada",
    confidence: null, impactSummary: def.outcome ?? null,
    metadata: [{ label: "Estado", value: action.enabled ? "Ligada" : "Desligada" }], examples: [], changeHistory: [],
  };
}

function buildCoreOrPromptDetail(agent: InlineAgent, tenantName: string, nodeId: string): NeuralNodeDetail {
  const isCore = nodeId.startsWith("core:");
  const persona = parsePersonaDraftSafe(agent.personaDraft);
  const rules = splitPersonaRules(persona.avoid);
  const vars = parseVariableDefinitions(agent.variableDefinitions);
  return {
    id: nodeId, title: isCore ? agent.name : "Instruções completas",
    categoryId: isCore ? "core" : "objectives", description: agent.objective || "Instruções que o agente segue.",
    fullContent: agent.systemPrompt || "Nenhuma instrução cadastrada.", origin: "Configuração do agente",
    privacyScope: isCore ? "system_config" : "reusable", clonable: !isCore,
    clonableReason: "Pode ir em cópias. O nome e os dados da empresa são retirados.", tenantId: agent.tenantId, tenantName,
    createdAt: agent.createdAt.toISOString(), updatedAt: agent.updatedAt.toISOString(),
    usageCount: null, usageLabel: null, confidence: null,
    impactSummary: `Segue ${rules.length} ${rules.length === 1 ? "regra" : "regras"} e coleta ${vars.length} ${vars.length === 1 ? "dado" : "dados"} dos contatos.`,
    metadata: [{ label: "Empresa", value: tenantName }, { label: "Segmento", value: persona.sector || "Não informado" }, { label: "Tom de voz", value: persona.tone || "Padrão" }],
    examples: [], changeHistory: [],
  };
}

function buildInlineAgentDetail(agent: InlineAgent, tenantName: string, nodeId: string): NeuralNodeDetail | null {
  if (nodeId.startsWith("cat:")) {
    const meta = NEURAL_CATEGORY_BY_ID[nodeId.slice(4) as NeuralCategoryId];
    if (!meta) return null;
    return {
      id: nodeId, title: meta.label, categoryId: meta.id, description: meta.description,
      fullContent: "",
      origin: "Configuração do agente", privacyScope: meta.defaultScope, clonable: meta.defaultScope === "reusable",
      clonableReason: meta.defaultScope === "reusable" ? "Os itens daqui podem ir em cópias." : "Os itens daqui são desta empresa.",
      tenantId: agent.tenantId, tenantName, createdAt: agent.createdAt.toISOString(), updatedAt: agent.updatedAt.toISOString(),
      usageCount: null, usageLabel: null, confidence: null, impactSummary: null, metadata: [], examples: [], changeHistory: [],
    };
  }
  if (nodeId.startsWith("item:tools:")) return buildToolNodeDetail(agent, tenantName, nodeId);
  if (nodeId === "item:flows:followup") {
    const action = agent.actions.find((a) => a.key === "follow_up");
    const cfg = parseFollowUpConfig(action?.config);
    return {
      id: nodeId, title: "Mensagens de retorno", categoryId: "flows", description: describeFollowUp(cfg),
      fullContent: cfg.noReply.steps.map((st, idx) => `${idx + 1}. Após ${formatDelay(st.delayMinutes)}${st.ai ? " (IA)" : ""}: ${st.message}`).join("\n") || "Nenhuma etapa.",
      origin: "Automação", privacyScope: "reusable", clonable: true, clonableReason: "Pode ir em cópias.",
      tenantId: agent.tenantId, tenantName, createdAt: agent.createdAt.toISOString(), updatedAt: agent.updatedAt.toISOString(),
      usageCount: action?.usageCount ?? 0, usageLabel: null, confidence: null, impactSummary: null,
      metadata: [{ label: "Horário de envio", value: `${cfg.window.startHour}h às ${cfg.window.endHour}h` }], examples: [], changeHistory: [],
    };
  }
  if (nodeId === "item:objectives:prompt" || nodeId === `core:${agent.id}`) return buildCoreOrPromptDetail(agent, tenantName, nodeId);
  return null;
}

/** Carrega os detalhes completos sob demanda ao clicar em qualquer nó do mapa neural. */
export async function loadNeuralNodeDetail(agentId: string, nodeId: string): Promise<NeuralNodeDetail | null> {
  return systemScope("admin: detalhe contextual de nó no mapa neural", async () => {
    const agent = await prisma.agent.findFirst({
      where: { id: agentId, archived: false },
      select: {
        id: true, name: true, tenantId: true, objective: true, systemPrompt: true, personaDraft: true,
        variableDefinitions: true, createdAt: true, updatedAt: true,
        tenant: { select: { name: true } },
        actions: { select: { key: true, enabled: true, config: true, usageCount: true, lastUsedAt: true } },
      },
    });
    if (!agent) return null;
    const tenantName = agent.tenant.name;
    if (nodeId.startsWith("item:knowledge:doc:")) return loadDocumentDetail(agent.tenantId, tenantName, agent.id, nodeId.slice("item:knowledge:doc:".length));
    if (nodeId.startsWith("item:learnings:gap:")) return loadGapDetail(agent.tenantId, tenantName, nodeId.slice("item:learnings:gap:".length));
    return buildInlineAgentDetail(agent, tenantName, nodeId) ?? await loadEntityRecordDetail(agent.tenantId, tenantName, nodeId);
  });
}
