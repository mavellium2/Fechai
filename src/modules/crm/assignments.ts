import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { lockCrmAdmission } from "./admission";
import { moveLeadToStage } from "./automatic-stage";
import { realBoardLeads } from "./lead-scope";
import { closeHandoffNoticesTimed } from "@/modules/agent-engine/handoff-notice";
import { handoffGroupText, reflectHandoffInGroup, reopenHandoffAfterRelease, teamMemberName } from "./handoff-panel";
import { recordCrmTrail, secondsBetween } from "./trail";
import { teamMemberWhere } from "@/modules/team/members";
import { teamRolesWith } from "@/lib/permissions";

export type CrmAssignee = { tenantId: string; leadId: string; conversationId: string; userId: string };
export type AssumeResult = "claimed" | "owned" | "assigned_elsewhere" | "unavailable";

/**
 * Atribuição condicional: só a conversa sem responsável muda, na mesma
 * transação do histórico (`ConversationAssignment`). Dois cliques ao mesmo
 * tempo: um vence, o outro recebe `assigned_elsewhere`.
 */
async function assignIfFree(
  db: Prisma.TransactionClient,
  scope: Prisma.ConversationWhereInput,
  { tenantId, conversationId, userId }: { tenantId: string; conversationId: string; userId: string },
) {
  const [conversation, actor] = await Promise.all([
    db.conversation.findFirst({ where: scope, select: { assignedUserId: true } }),
    db.user.findFirst({ where: { id: userId, ...teamMemberWhere(tenantId), teamRole: { in: teamRolesWith("conversas:atender") } }, select: { id: true } }),
  ]);
  if (!conversation || !actor) return "unavailable" as const;
  if (conversation.assignedUserId === userId) return "owned" as const;
  if (conversation.assignedUserId) return "assigned_elsewhere" as const;

  const assignedAt = new Date();
  const change = await db.conversation.updateMany({
    where: { ...scope, assignedUserId: null },
    data: { assignedUserId: userId, assignedAt, agentPaused: true, needsHuman: false },
  });
  if (!change.count) {
    const current = await db.conversation.findFirst({ where: scope, select: { assignedUserId: true } });
    return current?.assignedUserId === userId ? "owned" as const : "assigned_elsewhere" as const;
  }
  return db.conversationAssignment.create({
    data: { tenantId, conversationId, toUserId: userId, actorUserId: userId, via: "panel", createdAt: assignedAt },
    select: { id: true, createdAt: true },
  });
}

/**
 * Depois de assumir: fecha a espera e, só se havia uma aberta, conta no grupo
 * (o grupo fica sabendo do transbordo de que foi avisado, nunca de uma espera
 * antiga). Um evento `handoff.assumed` na trilha por assunção (CRM-11), com o
 * tempo de espera quando havia uma.
 */
async function finishClaim(tenantId: string, leadId: string, conversationId: string, userId: string, at: Date) {
  const wait = await closeHandoffNoticesTimed(tenantId, conversationId, { status: "assumed", via: "panel", userId }, at);
  await recordCrmTrail({
    tenantId, event: "handoff.assumed", actor: { kind: "user", userId }, leadId,
    meta: { via: "panel", action: "claim", conversationId, waitSeconds: secondsBetween(wait.since, at) },
  });
  if (wait.closed > 0) {
    await reflectHandoffInGroup(tenantId, conversationId, handoffGroupText.assumed(await teamMemberName(tenantId, userId)));
  }
}

/** Assunção do painel. A atribuição e o evento compartilham uma transação. */
export async function claimCrmConversation({ tenantId, leadId, conversationId, userId }: CrmAssignee): Promise<AssumeResult> {
  const result = await prisma.$transaction(async (db) => {
    await lockCrmAdmission(db, tenantId, "shared");
    const scope = { id: conversationId, tenantId, isTest: false, lead: { ...realBoardLeads(tenantId), id: leadId } };
    return assignIfFree(db, scope, { tenantId, conversationId, userId });
  }, { isolationLevel: "ReadCommitted" });
  if (typeof result === "string") return result;
  await finishClaim(tenantId, leadId, conversationId, userId, result.createdAt);
  await moveLeadToStage(tenantId, leadId, "human", "user", {
    userId, conversationId, reason: "human_assumed", key: result.id, at: result.createdAt,
  });
  return "claimed";
}

export type ReleaseResult = "released" | "not_assigned" | "assigned_elsewhere" | "unavailable";

/**
 * "Liberar para a fila" (SEG-11): a conversa fica sem responsável e volta a
 * aguardar a equipe. A IA continua pausada (quem libera não devolve para a IA;
 * isso é `returnConversationToAi`). Condicional: só libera se o responsável é
 * o esperado, como a transferência. Histórico em `ConversationAssignment`, um
 * evento `handoff.released` na trilha e uma espera nova (`HandoffNotice`,
 * gatilho `release`): o prazo do transbordo volta a contar, e o grupo é avisado
 * citando a espera anterior (`reopenHandoffAfterRelease`).
 */
export async function releaseConversation(input: {
  tenantId: string;
  conversationId: string;
  actor: { kind: "user"; userId: string } | { kind: "system" };
  expectedUserId?: string;
  via: "panel" | "deactivation";
  at?: Date;
}): Promise<ReleaseResult> {
  const at = input.at ?? new Date();
  const conversation = await prisma.conversation.findFirst({
    where: { id: input.conversationId, tenantId: input.tenantId },
    select: { assignedUserId: true, isTest: true, leadId: true },
  });
  if (!conversation || conversation.isTest) return "unavailable";
  if (!conversation.assignedUserId) return "not_assigned";
  const previous = input.expectedUserId ?? conversation.assignedUserId;
  if (previous !== conversation.assignedUserId) return "assigned_elsewhere";

  const released = await prisma.$transaction(async (db) => {
    const change = await db.conversation.updateMany({
      where: { id: input.conversationId, tenantId: input.tenantId, assignedUserId: previous },
      data: { assignedUserId: null, assignedAt: null, needsHuman: true, agentPaused: true },
    });
    if (!change.count) return false;
    await db.conversationAssignment.create({
      data: {
        tenantId: input.tenantId, conversationId: input.conversationId, fromUserId: previous, toUserId: null,
        actorUserId: input.actor.kind === "user" ? input.actor.userId : previous, via: input.via, createdAt: at,
      },
    });
    return true;
  }, { isolationLevel: "ReadCommitted" });
  if (!released) return "assigned_elsewhere";
  await recordCrmTrail({
    tenantId: input.tenantId, event: "handoff.released", actor: input.actor, leadId: conversation.leadId,
    meta: { via: input.via, conversationId: input.conversationId },
  });
  // A conversa volta a esperar: espera nova (o prazo volta a contar) e aviso no grupo.
  await reopenHandoffAfterRelease(input.tenantId, input.conversationId, input.actor.kind === "user" ? input.actor.userId : null);
  return "released";
}

/**
 * Desativou um membro (SEG-06): as conversas que estavam com ele voltam para a
 * fila. Nenhuma conversa aberta fica com quem não entra mais no painel.
 */
export async function releaseConversationsOf(tenantId: string, userId: string, actorUserId: string): Promise<number> {
  const assigned = await prisma.conversation.findMany({
    where: { tenantId, assignedUserId: userId },
    select: { id: true },
  });
  let count = 0;
  for (const { id } of assigned) {
    const result = await releaseConversation({
      tenantId, conversationId: id, actor: { kind: "user", userId: actorUserId }, expectedUserId: userId, via: "deactivation",
    });
    if (result === "released") count++;
  }
  return count;
}

/**
 * Assumir fora do card (Conversas, resposta pelo painel). Com o CRM ligado é o
 * mesmo `claimCrmConversation`; sem CRM, a mesma atribuição condicional, sem
 * quadro. Conversa de teste não tem responsável (`unavailable`).
 */
export async function assumeConversation({ tenantId, conversationId, userId }: {
  tenantId: string; conversationId: string; userId: string;
}): Promise<AssumeResult> {
  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, tenantId },
    select: { leadId: true, isTest: true, tenant: { select: { crmEnabled: true, status: true } } },
  });
  if (!conversation || conversation.isTest) return "unavailable";
  if (conversation.tenant.crmEnabled && conversation.tenant.status === "active") {
    return claimCrmConversation({ tenantId, leadId: conversation.leadId, conversationId, userId });
  }
  const result = await prisma.$transaction(
    (db) => assignIfFree(db, { id: conversationId, tenantId, isTest: false }, { tenantId, conversationId, userId }),
    { isolationLevel: "ReadCommitted" },
  );
  if (typeof result === "string") return result;
  await finishClaim(tenantId, conversation.leadId, conversationId, userId, result.createdAt);
  return "claimed";
}
