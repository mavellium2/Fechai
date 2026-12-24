import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { parseVariableDefinitions } from "@/modules/crm/variables";
import { catalogVoiceByReferenceId } from "@/modules/voice/catalog";
import { RECESSES_KEY, recessBook } from "@/modules/agent-engine/recesses";
import {
  evaluateDocumentCloneEligibility,
  type CloneBlockedEntity,
  type CloneBlueprint,
  type CloneBlueprintDocument,
} from "./clone-policy";
import { parsePersonaDraftSafe, splitPersonaRules } from "./clone-sanitizers";
import {
  buildFlowsAndToolsCategories,
  buildIdentityAndPersonalityCategories,
  buildIntegrationsKnowledgeAutomationsCategories,
  buildPromptsAndRulesCategories,
  buildVoiceCategory,
  excerptText,
} from "./clone-blueprint-categories";

function buildBlockedItems(counts: {
  conversations: number;
  leads: number;
  memories: number;
  learnings: number;
  privateDocs: number;
  integrations: number;
  operational: number;
  hasRecordedVoice: boolean;
}): CloneBlockedEntity[] {
  const blocked: CloneBlockedEntity[] = [
    { key: "conversations", label: "Conversas", count: counts.conversations, reason: "Têm dados pessoais dos contatos.", category: "privacy" },
    { key: "leads", label: "Contatos e negociações", count: counts.leads, reason: "Nomes e telefones são da empresa de origem.", category: "privacy" },
    { key: "memories", label: "O que ele guardou dos contatos", count: counts.memories, reason: "Respostas e resumos das conversas.", category: "learning" },
    { key: "learnings", label: "Dúvidas respondidas", count: counts.learnings, reason: "Vieram de perguntas de contatos da origem.", category: "learning" },
    { key: "private_docs", label: "Documentos da empresa", count: counts.privateDocs, reason: "Só vão os que foram liberados para cópias.", category: "privacy" },
    { key: "credentials", label: "Conexões e senhas", count: counts.integrations, reason: "WhatsApp, agendas e outros sistemas conectados.", category: "credentials" },
    { key: "appointments", label: "Agenda, recessos e avaliações", count: counts.operational, reason: "São da rotina da empresa de origem.", category: "operational" },
  ];
  if (counts.hasRecordedVoice) {
    blocked.push({ key: "recorded_voice", label: "Voz gravada", count: 1, reason: "É a voz de uma pessoa da empresa de origem.", category: "privacy" });
  }
  return blocked;
}

async function queryAgentForBlueprint(sourceAgentId: string) {
  return prisma.agent.findFirst({
    where: { id: sourceAgentId, archived: false },
    select: {
      id: true, name: true, tenantId: true, enabled: true, isPrimary: true,
      systemPrompt: true, objective: true, personaDraft: true, variableDefinitions: true,
      birthdayReminderConfig: true, noShowConfig: true, listenAudio: true, stopOnEmoji: true,
      speakReplies: true, voiceId: true, voiceSource: true, voiceStyle: true,
      voicePrompt: true, speechBlocklist: true, createdAt: true, updatedAt: true,
      tenant: {
        select: {
          id: true, name: true,
          _count: { select: { leads: { where: { isTest: false } }, knowledgeItems: true, whatsappInstances: true, mcpTokens: { where: { revokedAt: null } } } },
          calendar: { select: { id: true } }, clinicorp: { select: { id: true } },
          icloud: { select: { id: true } }, bitrix: { select: { tenantId: true } },
        },
      },
      actions: { orderBy: { key: "asc" }, select: { key: true, enabled: true, config: true } },
      knowledgeDocs: {
        orderBy: { createdAt: "desc" },
        select: { id: true, title: true, content: true, status: true, fileUrl: true, reusable: true, sourceKind: true, retrievalCount: true, createdAt: true, _count: { select: { chunks: true } } },
      },
      _count: { select: { conversations: { where: { isTest: false } }, appointments: true, knowledgeGaps: true, satisfactionSurveys: { where: { isTest: false } } } },
    },
  });
}

/** Monta o Raio-X completo de clonagem para um agente, separando itens clonáveis e bloqueados. */
export async function buildCloneBlueprint(sourceAgentId: string): Promise<CloneBlueprint | null> {
  return systemScope("admin: blueprint de clonagem de agente", async () => {
    const agent = await queryAgentForBlueprint(sourceAgentId);
    if (!agent) return null;

    const [gapDocs, memoriesCount, insightsCount] = await Promise.all([
      prisma.knowledgeGap.findMany({ where: { tenantId: agent.tenantId, documentId: { not: null } }, select: { documentId: true } }),
      prisma.conversation.count({
        where: { tenantId: agent.tenantId, agentId: agent.id, isTest: false, OR: [{ summary: { not: null } }, { editedVariables: { isEmpty: false } }] },
      }),
      prisma.conversationInsight.count({ where: { tenantId: agent.tenantId, conversation: { agentId: agent.id, isTest: false } } }),
    ]);

    const gapDocIds = new Set(gapDocs.map((g) => g.documentId).filter((id): id is string => Boolean(id)));
    const persona = parsePersonaDraftSafe(agent.personaDraft);
    const rules = splitPersonaRules(persona.avoid);
    const variables = parseVariableDefinitions(agent.variableDefinitions);
    const catalogVoice = agent.voiceSource === "catalog" ? catalogVoiceByReferenceId(agent.voiceId) : undefined;
    const hasRecordedVoice = Boolean(agent.voiceId && agent.voiceSource !== "catalog");
    const actionsByKey = new Map(agent.actions.map((a) => [a.key, { enabled: a.enabled, config: a.config }]));
    const recessAction = actionsByKey.get(RECESSES_KEY);
    const recessesCount = recessAction ? (recessBook.safeParse(recessAction.config).data?.items.filter((i) => !i.canceled).length ?? 0) : 0;

    const documents: CloneBlueprintDocument[] = agent.knowledgeDocs.map((doc) => {
      const check = evaluateDocumentCloneEligibility(doc, gapDocIds);
      return {
        id: doc.id, title: doc.title, preview: excerptText(doc.content, 240), charCount: doc.content.length,
        chunkCount: doc._count.chunks, status: doc.status, sourceKind: doc.sourceKind,
        createdAt: doc.createdAt.toISOString(), retrievalCount: doc.retrievalCount,
        reusable: doc.reusable, eligible: check.eligible,
        canClassify: evaluateDocumentCloneEligibility({ ...doc, reusable: true }, gapDocIds).eligible, ...(check.eligible ? {} : { blockReason: check.reason }),
      };
    });

    const eligibleDocsCount = documents.filter((d) => d.eligible).length;
    const integrationsCount = agent.tenant._count.whatsappInstances + Number(Boolean(agent.tenant.calendar)) +
      Number(Boolean(agent.tenant.clinicorp)) + Number(Boolean(agent.tenant.icloud)) +
      Number(Boolean(agent.tenant.bitrix)) + agent.tenant._count.mcpTokens;
    const sourceNames = [agent.tenant.name, persona.businessName].filter((s) => s.trim().length >= 3);

    return {
      sourceAgent: {
        id: agent.id, name: agent.name, tenantId: agent.tenantId, tenantName: agent.tenant.name,
        enabled: agent.enabled, isPrimary: agent.isPrimary, businessName: persona.businessName,
        createdAt: agent.createdAt.toISOString(), updatedAt: agent.updatedAt.toISOString(),
      },
      categories: [
        ...buildIdentityAndPersonalityCategories(agent, persona),
        ...buildPromptsAndRulesCategories(agent, persona, rules, variables),
        buildVoiceCategory(agent, catalogVoice, hasRecordedVoice),
        ...buildFlowsAndToolsCategories(actionsByKey),
        ...buildIntegrationsKnowledgeAutomationsCategories(agent, actionsByKey, eligibleDocsCount, documents.length),
      ],
      variables, rules, documents,
      blockedItems: buildBlockedItems({
        conversations: agent._count.conversations, leads: agent.tenant._count.leads,
        memories: memoriesCount + insightsCount, learnings: agent._count.knowledgeGaps + agent.tenant._count.knowledgeItems,
        privateDocs: documents.length - eligibleDocsCount, integrations: integrationsCount,
        operational: agent._count.appointments + agent._count.satisfactionSurveys + recessesCount, hasRecordedVoice,
      }),
      promptMentionsBusiness: sourceNames.some((n) => agent.systemPrompt.toLowerCase().includes(n.toLowerCase())),
      hasCatalogVoice: Boolean(catalogVoice), hasRecordedVoice,
    };
  });
}
