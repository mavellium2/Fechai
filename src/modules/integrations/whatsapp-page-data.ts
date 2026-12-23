import { prisma } from "@/lib/prisma";
import { listUnits } from "@/modules/units/units";
import { instancesOfUnit, resolveUnit } from "./unit";

/**
 * Fatos que as duas telas de WhatsApp (QR code e API oficial) leem: unidades,
 * a linha de cada conexão da unidade escolhida, o agente e as regras da conta.
 * Cada tela usa só o que é dela.
 */
export async function loadWhatsappPageData(tenantId: string, requestedUnit?: string) {
  const since = new Date(Date.now() - 7 * 86_400_000);
  const [allInstances, inboundLast7, tenant, agent, units] = await Promise.all([
    prisma.whatsappInstance.findMany({ where: { tenantId } }),
    prisma.message.count({ where: { role: "user", createdAt: { gte: since }, conversation: { tenantId } } }),
    prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { whatsappIgnoreGroups: true, metaWhatsappEnabled: true, evolutionWhatsappEnabled: true },
    }),
    prisma.agent.findFirst({
      where: { tenantId, archived: false },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
      select: { name: true, enabled: true },
    }),
    // SEG-07: cada unidade tem os próprios números. A principal vem primeiro.
    listUnits(tenantId),
  ]);
  const unit = resolveUnit(units, requestedUnit);
  const instances = instancesOfUnit(allInstances, units, unit?.id);
  const metaEnabled = tenant?.metaWhatsappEnabled ?? false;
  // O QR aceita vários números por unidade, na ordem em que foram abertos.
  const evolutionRows = instances.filter((i) => i.provider !== "meta").sort((a, b) => a.slot - b.slot);
  return {
    units,
    unit,
    unitId: unit?.id,
    inboundLast7,
    metaEnabled,
    evolutionEnabled: tenant?.evolutionWhatsappEnabled ?? true,
    ignoreGroups: tenant?.whatsappIgnoreGroups ?? true,
    agentName: agent?.name ?? "Agente",
    agentEnabled: agent?.enabled ?? false,
    evolutionRows,
    evolutionRow: evolutionRows[0] ?? null,
    // Falha fechada para linhas antigas ou alteradas à mão: sem liberação do
    // admin, nem o cartão da Meta nem um status conectado residual ficam expostos.
    metaRow: metaEnabled ? (instances.find((i) => i.provider === "meta") ?? null) : null,
  };
}
