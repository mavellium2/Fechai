/** Leitura da descoberta do cliente para o modo `agent_flow` (conta vem do ator, nunca do modelo). */
import { getProfile } from "@/modules/agent-profile/service";
import { discoveryFrom, type Discovery } from "./first-agent";

export async function loadDiscovery(tenantId: string): Promise<Discovery> {
  const profile = await getProfile(tenantId);
  return discoveryFrom(profile.niche, profile.values);
}
