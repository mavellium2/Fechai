import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/permissions";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { listUnits } from "@/modules/units/units";
import { limitLabel, teamLimits } from "@/modules/billing/team-limits";
import { UnitsPanel } from "./UnitsPanel";

export const metadata: Metadata = { title: "Unidades" };

/** Tela Unidades (SEG-07): as filiais da conta, quem responde em cada uma e o limite do plano. */
export default async function UnidadesPage() {
  const { tenantId, member } = await requirePagePermission("usuarios:gerenciar");
  const [units, agents, limits] = await Promise.all([
    listUnits(tenantId, { includeInactive: true }),
    prisma.agent.findMany({ where: { tenantId, archived: false }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    teamLimits(tenantId),
  ]);

  return (
    <div className="grid items-start gap-4 xl:grid-cols-3 lg:gap-5">
      <Card className="settings-surface min-w-0 p-5 lg:p-6 xl:col-span-2">
        <CardTitle
          hint="Cada unidade tem os próprios números de WhatsApp e pode ter um agente próprio. Toda conta começa com a Unidade principal."
          action={<span className="text-xs text-white/60">{limits.units.used} de {limits.units.limit}</span>}
        >
          Unidades
        </CardTitle>
        <UnitsPanel
          units={units.map((unit) => ({ ...unit }))}
          agents={agents.map((agent) => ({ value: agent.id, label: agent.name }))}
          limitReached={limits.units.used >= limits.units.limit}
          limitText={limitLabel("units", limits.units.limit)}
        />
      </Card>

      <Card className="settings-surface p-5 lg:p-6">
        <CardTitle hint="Definido pelo plano da conta. Para ir além, fale com o suporte.">Limites do plano</CardTitle>
        <ul className="space-y-2 text-sm text-white/70">
          <li>Unidades: {limits.units.used} de {limits.units.limit}</li>
          <li>Números de WhatsApp conectados: {limits.whatsappNumbers.used} de {limits.whatsappNumbers.limit}</li>
        </ul>
        {hasPermission(member, "integracoes:gerenciar") && (
          <ButtonLink href="/integracoes/whatsapp" variant="soft" size="sm" className="mt-4">Conectar números</ButtonLink>
        )}
      </Card>
    </div>
  );
}
