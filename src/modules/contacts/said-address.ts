import { prisma } from "@/lib/prisma";
import { parseConversationVariables } from "@/modules/agent-engine/variables";

/** O que o contato disse sobre onde mora: `{{endereco}}` e a cidade registrada pelo agente. */
export async function loadSaidAddress(tenantId: string, leadId: string) {
  const conversation = await prisma.conversation.findFirst({
    where: { tenantId, leadId },
    select: { variables: true, insight: { select: { tenantId: true, city: true } } },
  });
  return saidAddress(tenantId, conversation);
}

export function saidAddress(tenantId: string, conversation: { variables: unknown; insight?: { tenantId: string; city: string | null } | null } | null | undefined) {
  return {
    endereco: parseConversationVariables(conversation?.variables).endereco ?? null,
    city: conversation?.insight?.tenantId === tenantId ? conversation.insight.city : null,
  };
}
