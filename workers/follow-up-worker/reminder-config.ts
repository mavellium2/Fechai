import { prisma } from "../../src/lib/prisma";
import { parseScheduleConfig, type ScheduleConfig } from "../../src/modules/scheduling/config";

/**
 * A configuração GERAL de lembretes de cada conta: a do agente principal (o
 * que atende o WhatsApp), com `schedule_meeting` ligada.
 *
 * É a conta, e não o `agentId` gravado na consulta, que decide — a mesma regra
 * de `/agenda`, que mostra os lembretes do principal como "Do agente". Ler pelo
 * `agentId` fazia a tela prometer uma coisa e o worker fazer outra: consulta
 * marcada antes de trocar o agente do WhatsApp (ou por um agente apagado, que
 * deixa `agentId` null) seguia uma config sem lembrete, e só disparava depois
 * que alguém salvava lembretes próprios nela.
 */
export async function loadAccountScheduleConfigs(tenantId?: string): Promise<Map<string, ScheduleConfig>> {
  // A configuração dos lembretes mora na ação `schedule_meeting` (não numa
  // ação própria), e só age com a ação LIGADA — mesma regra de
  // `getActiveHandoffConfig`: config salva com a ação desligada não atua.
  const enabled = await prisma.tenantAction.findMany({
    where: { ...(tenantId === undefined ? {} : { tenantId }), key: "schedule_meeting", enabled: true, tenant: { status: "active" } },
    select: { tenantId: true, agentId: true, config: true },
  });
  if (enabled.length === 0) return new Map();

  // Mesma ordem de `resolveAgent`: é o agente que atende o WhatsApp.
  const agents = await prisma.agent.findMany({
    where: { tenantId: tenantId ?? { in: [...new Set(enabled.map((a) => a.tenantId))] }, archived: false },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    select: { id: true, tenantId: true },
  });
  const primaryByTenant = new Map<string, string>();
  for (const agent of agents) {
    if (!primaryByTenant.has(agent.tenantId)) primaryByTenant.set(agent.tenantId, agent.id);
  }

  return new Map(
    enabled
      .filter((a) => primaryByTenant.get(a.tenantId) === a.agentId)
      .map((a) => [a.tenantId, parseScheduleConfig(a.config)]),
  );
}
