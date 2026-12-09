import { prisma } from "@/lib/prisma";
import { returnHandoffNotices } from "@/modules/agent-engine/handoff-notice";
import { handoffGroupText, reflectHandoffInGroup, teamMemberName } from "@/modules/crm/handoff-panel";
import { recordCrmTrail } from "@/modules/crm/trail";
import { logProtectedFailure } from "@/lib/protected-log";

/**
 * Encerra o atendimento: sai da fila, solta o responsável e deixa a IA pronta
 * para a próxima mensagem do contato, sem responder agora. Não move card no
 * CRM, e a esteira de follow-up não fala com quem foi encerrado.
 */
export async function closeConversationService({ tenantId, conversationId, userId, at = new Date() }: {
  tenantId: string; conversationId: string; userId: string; at?: Date;
}): Promise<"closed" | "unavailable"> {
  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, tenantId, isTest: false }, select: { leadId: true, assignedUserId: true },
  });
  if (!conversation) return "unavailable";
  const change = await prisma.conversation.updateMany({
    where: { id: conversationId, tenantId, isTest: false },
    data: { closedAt: at, needsHuman: false, agentPaused: false, assignedUserId: null, assignedAt: null },
  });
  if (!change.count) return "unavailable";
  if (conversation.assignedUserId) {
    await prisma.conversationAssignment.create({
      data: { tenantId, conversationId, fromUserId: conversation.assignedUserId, toUserId: null, actorUserId: userId, via: "panel", createdAt: at },
    }).catch(() => logProtectedFailure("[fila] encerramento sem registro no histórico de responsáveis"));
  }
  // Sem isto a devolução automática poderia responder um atendimento encerrado.
  const open = await returnHandoffNotices(tenantId, conversationId, at, "panel");
  await recordCrmTrail({
    tenantId, event: "handoff.closed", actor: { kind: "user", userId }, leadId: conversation.leadId,
    meta: { via: "panel", conversationId, fromUserId: conversation.assignedUserId },
  });
  if (open > 0) await reflectHandoffInGroup(tenantId, conversationId, handoffGroupText.closed(await teamMemberName(tenantId, userId)));
  return "closed";
}
