import { cache } from "react";
import { prisma } from "@/lib/prisma";
import type { Permission } from "@/lib/permissions";
import { currentSupportAccess } from "./support-access";
import { getSupportConversationAccess } from "./support-conversation-access";

/** Plano, cobrança e exclusão continuam só com o Dono. */
const ALWAYS_DENIED: Permission[] = ["conta:gerenciar"];

/** Áreas que mostram conversas de contatos: só abrem se a clínica permitir. */
const CONVERSATION_AREAS: Permission[] = [
  "conversas:ver", "conversas:atender", "pacientes:lgpd", "crm:ver", "crm:operar", "crm:configurar",
];

export type ConversationAccess = "open" | "request" | "PENDING" | "DENIED" | "REVOKED";

/**
 * Painel que o superadmin está vendo: a conta, o Dono em nome de quem ela abre e
 * o que o suporte não pode. Nulo sem acesso válido. Uma leitura por requisição.
 */
export const supportPanel = cache(async (actorId: string) => {
  const access = await currentSupportAccess(actorId);
  if (!access) return null;
  const [owner, { required, request }] = await Promise.all([
    prisma.user.findFirst({
      where: { tenantId: access.tenantId, role: "OWNER", teamRole: "OWNER", active: true },
      orderBy: { createdAt: "asc" },
      select: { id: true, email: true, tenant: { select: { name: true } } },
    }),
    getSupportConversationAccess(access),
  ]);
  if (!owner) return null;
  const status = request?.status;
  const conversations: ConversationAccess = !required || status === "APPROVED" ? "open" : status ?? "request";
  return {
    tenantId: access.tenantId,
    tenantName: owner.tenant?.name ?? "cliente",
    owner: { id: owner.id, email: owner.email },
    conversations,
    deniedPermissions: conversations === "open" ? ALWAYS_DENIED : [...ALWAYS_DENIED, ...CONVERSATION_AREAS],
  };
});
