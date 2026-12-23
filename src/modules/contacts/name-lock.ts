import { prisma } from "@/lib/prisma";

/** Nome digitado pela equipe fica travado: a próxima mensagem do contato não o sobrescreve. */
export async function lockLeadName(tenantId: string, leadId: string) {
  await prisma.lead.update({ where: { id: leadId, tenantId }, data: { nameEditedAt: new Date() } });
}
