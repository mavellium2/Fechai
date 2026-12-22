import { prisma } from "@/lib/prisma";

/** A conversa real do contato do Direct, com a última mensagem dele (base da janela de 24 h). */
export async function findInstagramConversation(tenantId: string, leadId: string) {
  return prisma.conversation.findFirst({
    where: { tenantId, leadId, isTest: false }, select: { id: true, lastInboundAt: true },
  });
}
