import type { Prisma } from "@prisma/client";

/**
 * Paciente importado que nunca conversou está na base, mas não é um contato que
 * chegou: fica fora de contagens, CRM e integrações de saída. Use dentro de `AND`.
 */
export const engagedLead: Prisma.LeadWhereInput = { OR: [{ importedAt: null }, { conversation: { isNot: null } }] };
