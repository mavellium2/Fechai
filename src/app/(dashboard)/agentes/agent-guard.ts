/** Base das actions de /agentes. Não é "use server": nada daqui é chamado pelo navegador. */
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/session";
import { getAgentOwned } from "@/modules/agents/manage";

export type Result = { ok: boolean; error?: string; info?: string };

/**
 * Todas as actions recebem `agentId` e passam por `requireAgent`: o id vem da
 * URL, então sem a checagem de dono trocar o id na barra de endereço daria
 * acesso ao agente de outra conta.
 */
export async function requireAgent(agentId: string) {
  const { tenantId } = await requirePermission("agentes:configurar");
  const agent = await getAgentOwned(tenantId, agentId);
  if (!agent) return { tenantId, agent: null as null };
  return { tenantId, agent };
}

export function revalidateAgent(agentId: string) {
  revalidatePath("/agentes");
  revalidatePath(`/agentes/${agentId}`);
  revalidatePath("/onboarding");
  revalidatePath("/inicio");
}
