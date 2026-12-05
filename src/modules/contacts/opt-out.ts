import type { Prisma } from "@prisma/client";

/**
 * Contato que não recebe disparo, pesquisa nem follow-up: pediu para parar na
 * conversa ou a equipe registrou na ficha. Compor sempre com `tenantId`.
 */
export const optedOutLead = {
  OR: [{ optOutAt: { not: null } }, { conversation: { is: { followUpReason: "stop" } } }],
} satisfies Prisma.LeadWhereInput;
