import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { fieldByKey, nicheOf } from "@/modules/agent-profile/fields";
import { maskName, maskText } from "@/modules/knowledge-gaps/mask";
import { doubtLabel, lossLabel } from "@/modules/lead-insights/categories";
import { topicLabel } from "@/modules/satisfaction/categories";
import { countLearnings, pageLearnings, topLabels, type LearningRef } from "./learning-feed";
import type { CompanyLearningPage, CompanyLearningSnapshot, LearningEntry, LearningKind } from "./types";

type Scope = { tenantId: string; agentId: string; isOwnerTenant: boolean };

/** Empresa sem ligação com o agente cai na dona dele: pedir outra não abre dado alheio. */
async function resolveCompanyScope(agentId: string, requestedTenantId?: string): Promise<Scope | null> {
  const agent = await prisma.agent.findFirst({ where: { id: agentId, archived: false }, select: { id: true, tenantId: true } });
  if (!agent) return null;
  const own = { tenantId: agent.tenantId, agentId: agent.id, isOwnerTenant: true };
  if (!requestedTenantId || requestedTenantId === agent.tenantId) return own;
  const linked = await prisma.agentCloneRecord.findFirst({
    where: { OR: [{ sourceAgentId: agent.id, tenantId: requestedTenantId }, { targetAgentId: agent.id, sourceTenantId: requestedTenantId }] },
    select: { targetAgentId: true, sourceAgentId: true, tenantId: true },
  });
  if (!linked) return own;
  const linkedAgent = linked.tenantId === requestedTenantId ? linked.targetAgentId : linked.sourceAgentId;
  return { tenantId: requestedTenantId, agentId: linkedAgent ?? agent.id, isOwnerTenant: false };
}

const gapsOf = ({ tenantId, agentId }: Scope) => ({ tenantId, OR: [{ agentId }, { agentId: null }] });

/** Só id e data de tudo, sem limite: é barato e deixa os totais iguais ao que a lista mostra até o fim. */
async function loadLearningIndex(scope: Scope): Promise<LearningRef[]> {
  const { tenantId, agentId } = scope;
  const [gaps, items, proposals, changes] = await Promise.all([
    prisma.knowledgeGap.findMany({ where: { ...gapsOf(scope), status: { in: ["open", "answered"] } }, select: { id: true, status: true, firstAskedAt: true, answeredAt: true } }),
    prisma.knowledgeItem.findMany({ where: { tenantId, active: true }, select: { id: true, createdAt: true } }),
    prisma.agentChangeProposal.findMany({ where: { tenantId, agentId, status: "applied" }, select: { id: true, createdAt: true, appliedAt: true } }),
    prisma.agentProfileChange.findMany({ where: { tenantId }, select: { id: true, createdAt: true } }),
  ]);
  return [
    ...gaps.map((gap): LearningRef => ({ kind: gap.status === "open" ? "open" : "answered", id: gap.id, at: gap.answeredAt ?? gap.firstAskedAt })),
    ...items.map((item): LearningRef => ({ kind: "taught", id: item.id, at: item.createdAt })),
    ...proposals.map((proposal): LearningRef => ({ kind: "fixes", id: proposal.id, at: proposal.appliedAt ?? proposal.createdAt })),
    ...changes.map((change): LearningRef => ({ kind: "profile", id: change.id, at: change.createdAt })),
  ];
}

async function loadGapEntries(tenantId: string, ids: string[]): Promise<Array<[string, Omit<LearningEntry, "at" | "kind">]>> {
  const gaps = await prisma.knowledgeGap.findMany({
    where: { tenantId, id: { in: ids } },
    select: { id: true, question: true, status: true, askedCount: true, answer: true, answeredByRole: true, occurrences: { orderBy: { askedAt: "desc" }, take: 3, select: { question: true, conversation: { select: { lead: { select: { name: true, phone: true } } } } } } },
  });
  return gaps.map((gap) => {
    const leads = gap.occurrences.map((item) => item.conversation.lead);
    const known = { names: leads.map((lead) => lead.name), phones: leads.map((lead) => lead.phone) };
    const answeredBy = gap.answeredByRole === "mavellium" ? "Respondida pela Mavellium" : "Respondida pela empresa";
    return [gap.id, {
      id: `gap:${gap.id}`, nodeId: `item:learnings:gap:${gap.id}`, title: maskText(gap.question, known),
      detail: gap.answer || "Ninguém respondeu ainda.", source: gap.status === "answered" ? answeredBy : "O agente não soube responder", askedCount: gap.askedCount,
      examples: gap.occurrences.map((item) => `${maskName(item.conversation.lead.name)}: “${maskText(item.question, known)}”`),
    }];
  });
}

/** Busca o texto só dos itens da página. */
async function loadEntries(tenantId: string, refs: LearningRef[], segment: string | null): Promise<LearningEntry[]> {
  const idsOf = (...kinds: LearningKind[]) => refs.filter((ref) => kinds.includes(ref.kind)).map((ref) => ref.id);
  const [gaps, items, proposals, changes] = await Promise.all([
    loadGapEntries(tenantId, idsOf("open", "answered")),
    prisma.knowledgeItem.findMany({ where: { tenantId, id: { in: idsOf("taught") } }, select: { id: true, question: true, answer: true } }),
    prisma.agentChangeProposal.findMany({ where: { tenantId, id: { in: idsOf("fixes") } }, select: { id: true, reason: true } }),
    prisma.agentProfileChange.findMany({ where: { tenantId, id: { in: idsOf("profile") } }, select: { id: true, field: true, confirmed: true } }),
  ]);
  const niche = nicheOf(segment);
  const plain = { askedCount: null, examples: [] };
  const byId = new Map<string, Omit<LearningEntry, "at" | "kind">>([
    ...gaps,
    ...items.map((item) => [item.id, { ...plain, id: `qa:${item.id}`, nodeId: `item:knowledge:qa:${item.id}`, title: item.question, detail: item.answer, source: "Ensinada direto ao agente" }] as const),
    ...proposals.map((item) => [item.id, { ...plain, id: `prop:${item.id}`, nodeId: `item:learnings:proposal:${item.id}`, title: "Correção no jeito de atender", detail: item.reason || "Quem aprovou não escreveu o motivo.", source: "Aprovada no painel" }] as const),
    ...changes.map((item) => [item.id, { ...plain, id: `prof:${item.id}`, nodeId: "item:company:agent-profile", title: `Ficha atualizada: ${fieldByKey(item.field, niche)?.label ?? "outro campo"}`, detail: item.confirmed ? "Confirmado pela empresa." : "A empresa ainda não confirmou.", source: "Ficha da empresa" }] as const),
  ]);
  return refs.flatMap((ref) => {
    const entry = byId.get(ref.id);
    return entry ? [{ ...entry, kind: ref.kind, at: ref.at.toISOString() }] : [];
  });
}

/** Contagem feita no banco, sobre todas as conversas analisadas. */
async function loadPatterns({ tenantId, agentId }: Scope): Promise<{ analyzed: number; patterns: CompanyLearningSnapshot["patterns"] }> {
  const where = { tenantId, conversation: { agentId, isTest: false } };
  const [analyzed, procedures, cities, doubts, losses, surveys] = await Promise.all([
    prisma.conversationInsight.count({ where }),
    prisma.conversationInsight.groupBy({ by: ["procedure"], where, _count: { _all: true } }),
    prisma.conversationInsight.groupBy({ by: ["city"], where, _count: { _all: true } }),
    prisma.conversationInsight.groupBy({ by: ["firstQuestionKey"], where, _count: { _all: true } }),
    prisma.conversationInsight.groupBy({ by: ["lossReasonKey"], where, _count: { _all: true } }),
    prisma.satisfactionSurvey.findMany({ where: { tenantId, agentId, isTest: false, OR: [{ praiseTopics: { isEmpty: false } }, { topics: { isEmpty: false } }] }, select: { praiseTopics: true, topics: true } }),
  ]);
  const topics = (lists: string[][]) => topLabels(lists.flat().map((key) => ({ label: topicLabel(key), count: 1 })));
  return {
    analyzed,
    patterns: {
      topProcedures: topLabels(procedures.map((row) => ({ label: row.procedure, count: row._count._all }))),
      topCities: topLabels(cities.map((row) => ({ label: row.city, count: row._count._all }))),
      topFirstQuestions: topLabels(doubts.map((row) => ({ label: row.firstQuestionKey && doubtLabel(row.firstQuestionKey), count: row._count._all }))),
      topLossReasons: topLabels(losses.map((row) => ({ label: row.lossReasonKey && lossLabel(row.lossReasonKey), count: row._count._all }))),
      praiseTopics: topics(surveys.map((row) => row.praiseTopics)),
      improvementTopics: topics(surveys.map((row) => row.topics)),
    },
  };
}

async function loadTenant(tenantId: string) {
  return prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true, name: true, businessSegment: true } });
}

/**
 * O que o agente aprendeu em uma empresa: totais, padrões e a primeira página da lista.
 * Trechos de conversa saem mascarados. Ver não autoriza copiar.
 */
export async function loadCompanyLearningView(agentId: string, requestedTenantId?: string): Promise<CompanyLearningSnapshot | null> {
  return systemScope("admin: aprendizado do agente por empresa", async () => {
    const scope = await resolveCompanyScope(agentId, requestedTenantId);
    if (!scope) return null;
    const [tenant, index, { analyzed, patterns }] = await Promise.all([loadTenant(scope.tenantId), loadLearningIndex(scope), loadPatterns(scope)]);
    if (!tenant) return null;
    const { refs, nextOffset } = pageLearnings(index, null, 0);
    return {
      tenant: { id: tenant.id, name: tenant.name, isOwnerTenant: scope.isOwnerTenant },
      conversationsAnalyzed: analyzed, counts: countLearnings(index), patterns,
      learnings: await loadEntries(scope.tenantId, refs, tenant.businessSegment), nextOffset,
    };
  });
}

/** Próxima página da lista, de um tipo só ou de todos. */
export async function loadCompanyLearningPage(agentId: string, params: { tenantId?: string; kind: LearningKind | null; offset: number }): Promise<CompanyLearningPage | null> {
  return systemScope("admin: aprendizado do agente por empresa", async () => {
    const scope = await resolveCompanyScope(agentId, params.tenantId);
    if (!scope) return null;
    const [tenant, index] = await Promise.all([loadTenant(scope.tenantId), loadLearningIndex(scope)]);
    if (!tenant) return null;
    const { refs, nextOffset } = pageLearnings(index, params.kind, params.offset);
    return { learnings: await loadEntries(scope.tenantId, refs, tenant.businessSegment), nextOffset };
  });
}
