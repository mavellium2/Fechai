// Leituras da tela de criação. Escopo por conta em toda consulta.
import { prisma } from "@/lib/prisma";
import { nicheOf, type Niche } from "@/modules/agent-profile/fields";
import { channelLabel, replyingChannels } from "./channels";

export type CreateContext = {
  niche: Niche;
  /** Nomes (função) dos outros agentes da conta, para o aviso de impacto e a conversa. */
  otherAgents: { id: string; name: string; enabled: boolean }[];
  /** Números por onde um agente responderia agora (o banco; o provedor confirma ao ativar). */
  numbers: string[];
  /** Há agente já ativado: a partir daqui o número conectado pode ser reaproveitado. */
  hasActivated: boolean;
  suspended: boolean;
};

export async function loadCreateContext(tenantId: string, agentId: string): Promise<CreateContext | null> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { status: true, businessSegment: true, metaWhatsappEnabled: true, profile: { select: { niche: true } } },
  });
  if (!tenant) return null;
  const [others, channels] = await Promise.all([
    prisma.agent.findMany({ where: { tenantId, archived: false, NOT: { id: agentId } }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, enabled: true } }),
    replyingChannels(tenantId, tenant.metaWhatsappEnabled),
  ]);
  return {
    niche: nicheOf(tenant.profile?.niche ?? tenant.businessSegment),
    otherAgents: others,
    numbers: channels.map(channelLabel),
    hasActivated: others.some((agent) => agent.enabled),
    suspended: tenant.status === "suspended",
  };
}
