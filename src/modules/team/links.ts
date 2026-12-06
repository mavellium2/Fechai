import { prisma } from "@/lib/prisma";

/**
 * O que está preso a uma pessoa da equipe. `memberCrmWork` é o que precisa de um
 * novo responsável antes de desativar; `memberLinks` é tudo o que impede a
 * exclusão (várias dessas colunas viram nulas no banco ao apagar o usuário, e o
 * histórico perderia o autor). Modelo novo que aponte para `User` entra aqui.
 */

export async function memberCrmWork(tenantId: string, userId: string): Promise<{ conversationIds: string[]; tasks: number }> {
  const [conversations, tasks] = await Promise.all([
    prisma.conversation.findMany({ where: { tenantId, assignedUserId: userId, isTest: false }, select: { id: true } }),
    prisma.leadTask.count({ where: { tenantId, assignedUserId: userId, completedAt: null } }),
  ]);
  return { conversationIds: conversations.map((row) => row.id), tasks };
}

export type MemberLink = { label: string; count: number };

export async function memberLinks(tenantId: string, userId: string): Promise<MemberLink[]> {
  const groups: [string, Promise<number>[]][] = [
    ["Atendimentos atribuídos", [prisma.conversation.count({ where: { tenantId, assignedUserId: userId } })]],
    ["Tarefas do CRM", [prisma.leadTask.count({ where: { tenantId, assignedUserId: userId } })]],
    ["Contatos sob responsabilidade", [prisma.lead.count({ where: { tenantId, ownerUserId: userId } })]],
    ["Histórico de atendimento", [
      prisma.conversationAssignment.count({ where: { tenantId, OR: [{ fromUserId: userId }, { toUserId: userId }, { actorUserId: userId }] } }),
      prisma.handoffNotice.count({ where: { tenantId, assignedUserId: userId } }),
    ]],
    ["Movimentações no CRM", [prisma.leadTransition.count({ where: { tenantId, userId } })]],
    ["Oportunidades", [prisma.opportunity.count({ where: { tenantId, ownerUserId: userId } })]],
    ["Mensagens enviadas", [prisma.message.count({ where: { conversation: { tenantId }, sentByUserId: userId } })]],
    ["Campanhas e disparos", [
      prisma.campaign.count({ where: { tenantId, OR: [{ createdById: userId }, { updatedById: userId }] } }),
      prisma.campaignOverride.count({ where: { tenantId, OR: [{ createdById: userId }, { updatedById: userId }] } }),
      prisma.campaignLead.count({ where: { tenantId, assignedById: userId } }),
      prisma.broadcastCampaign.count({ where: { tenantId, confirmedBy: userId } }),
    ]],
    ["Respostas e revisões", [
      prisma.knowledgeGap.count({ where: { tenantId, answeredById: userId } }),
      prisma.satisfactionSurvey.count({ where: { tenantId, reviewedById: userId } }),
      prisma.reminderDispatch.count({ where: { tenantId, manualBy: userId } }),
    ]],
    ["Integrações criadas", [
      prisma.mcpToken.count({ where: { tenantId, createdById: userId } }),
      prisma.whatsappHistoryRecovery.count({ where: { tenantId, requestedBy: userId } }),
    ]],
    ["Conta de afiliado", [prisma.user.count({ where: { id: userId, tenantId, affiliate: { isNot: null } } })]],
  ];
  const counted = await Promise.all(groups.map(async ([label, counts]) => ({
    label, count: (await Promise.all(counts)).reduce((sum, value) => sum + value, 0),
  })));
  return counted.filter((link) => link.count > 0);
}
