import { maskText } from "@/modules/knowledge-gaps/mask";
import { DOCUMENT_SOURCE_LABEL, evaluateDocumentCloneEligibility } from "./clone-policy";
import type { NeuralCategoryId, NeuralEdge, NeuralNode } from "./types";

/** Itens que chegam em páginas: o mapa inicial e o "carregar mais" montam o mesmo nó. */
type Owner = { tenantId: string; tenantName: string };

export const times = (count: number) => (count === 1 ? "1 vez" : `${count.toLocaleString("pt-BR")} vezes`);
export const catNodeId = (categoryId: NeuralCategoryId) => `cat:${categoryId}`;

export const hierarchyEdge = (node: NeuralNode): NeuralEdge => ({ id: `h:${catNodeId(node.categoryId)}->${node.id}`, source: catNodeId(node.categoryId), target: node.id, kind: "hierarchy" });

export function documentNode(
  doc: { id: string; title: string; content: string; status: string; fileUrl: string | null; reusable: boolean; sourceKind: string; retrievalCount: number; lastRetrievedAt: Date | null; createdAt: Date },
  gapDocumentIds: ReadonlySet<string>, owner: Owner,
): NeuralNode {
  const check = evaluateDocumentCloneEligibility(doc, gapDocumentIds);
  return {
    id: `item:knowledge:doc:${doc.id}`, kind: "item", categoryId: "knowledge", label: doc.title,
    subtitle: doc.retrievalCount > 0 ? `Usado ${times(doc.retrievalCount)}` : "Ainda não foi usado",
    privacyScope: check.eligible ? "reusable" : "company_private", clonable: check.eligible,
    clonableReason: check.eligible ? "Liberado para cópias em outras empresas." : check.reason,
    origin: DOCUMENT_SOURCE_LABEL[doc.sourceKind] ?? "Documento", ...owner, createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.lastRetrievedAt?.toISOString() ?? null, usageCount: doc.retrievalCount, status: doc.status,
    entityType: "KnowledgeDocument", entityId: doc.id, preview: doc.content.slice(0, 180),
  };
}

export function taughtNode(item: { id: string; question: string; createdAt: Date }, owner: Owner): NeuralNode {
  return {
    id: `item:knowledge:qa:${item.id}`, kind: "item", categoryId: "knowledge", label: item.question.slice(0, 64), subtitle: "Pergunta ensinada",
    privacyScope: "company_private", clonable: false, clonableReason: "A resposta foi ensinada por esta empresa.", origin: "Ensinado ao agente",
    ...owner, createdAt: item.createdAt.toISOString(), entityType: "KnowledgeItem", entityId: item.id,
  };
}

const GAP_STATUS: Record<string, string> = { open: "Sem resposta", answered: "Respondida", dismissed: "Dispensada" };

export function gapNode(gap: { id: string; question: string; status: string; askedCount: number; answeredByRole: string | null; firstAskedAt: Date; answeredAt: Date | null }, owner: Owner): NeuralNode {
  return {
    id: `item:learnings:gap:${gap.id}`, kind: "item", categoryId: "learnings", label: maskText(gap.question).slice(0, 66),
    subtitle: `${GAP_STATUS[gap.status] ?? "Sem resposta"}, perguntada ${times(gap.askedCount)}`,
    privacyScope: "company_private", clonable: false, clonableReason: "Veio de dúvidas reais dos contatos desta empresa.",
    origin: gap.answeredByRole === "mavellium" ? "Mavellium" : gap.answeredByRole === "clinic" ? "Empresa" : "Fila de perguntas",
    ...owner, createdAt: gap.firstAskedAt.toISOString(), updatedAt: gap.answeredAt?.toISOString() ?? null,
    usageCount: gap.askedCount, status: gap.status, entityType: "KnowledgeGap", entityId: gap.id,
  };
}

export function proposalNode(proposal: { id: string; status: string; reason: string; createdAt: Date; appliedAt: Date | null }, owner: Owner): NeuralNode {
  return {
    id: `item:learnings:proposal:${proposal.id}`, kind: "item", categoryId: "learnings", label: "Correção no jeito de atender",
    subtitle: proposal.reason.slice(0, 62) || "Sem motivo escrito", privacyScope: "company_private", clonable: false,
    clonableReason: "Faz parte do histórico do agente nesta empresa.", origin: "Aprovada no painel", ...owner,
    createdAt: proposal.createdAt.toISOString(), updatedAt: proposal.appliedAt?.toISOString() ?? null, status: proposal.status,
    entityType: "AgentChangeProposal", entityId: proposal.id,
  };
}

export function auditNode(log: { id: string; label: string; actorEmail: string | null; actorRole: string; createdAt: Date }, owner: Owner): NeuralNode {
  return {
    id: `item:evolution:audit:${log.id}`, kind: "item", categoryId: "evolution", label: log.label, subtitle: log.actorEmail || log.actorRole,
    privacyScope: "system_config", clonable: false, clonableReason: "Registro do histórico deste agente.", origin: "Histórico do painel",
    ...owner, createdAt: log.createdAt.toISOString(), entityType: "AuditLog", entityId: log.id,
  };
}
