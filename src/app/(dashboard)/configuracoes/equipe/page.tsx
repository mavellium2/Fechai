import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { TEAM_ROLE_LABELS, type TeamRoleKey } from "@/lib/permissions";
import { dateLabel, dateTimeLabel, relativeTime } from "@/lib/format";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { listTeam } from "@/modules/team/manage";
import { listOpenInvitations } from "@/modules/team/invitations";
import { listUnits } from "@/modules/units/units";
import { limitLabel, teamLimits } from "@/modules/billing/team-limits";
import { InviteForm } from "./InviteForm";
import { MemberRow } from "./MemberRow";
import { InvitationRow } from "./InvitationRow";
import { UnitsPanel } from "./UnitsPanel";

export const metadata: Metadata = { title: "Equipe" };

/**
 * Tela Equipe (SEG-06/07): quem entra na conta, com que papel e em que
 * unidades. As travas (último Dono, Admin x Dono, a própria pessoa, limite do
 * plano) são do servidor; aqui os controles só refletem o que vai passar.
 */
export default async function EquipePage() {
  const { tenantId, member } = await requirePagePermission("usuarios:gerenciar");
  const now = new Date();
  const [team, invitations, units, memberUnits, agents, limits] = await Promise.all([
    listTeam(tenantId),
    listOpenInvitations(tenantId),
    listUnits(tenantId, { includeInactive: true }),
    prisma.userUnit.findMany({ where: { tenantId }, select: { userId: true, unitId: true } }),
    prisma.agent.findMany({ where: { tenantId, archived: false }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    teamLimits(tenantId),
  ]);

  const isOwner = member.teamRole === "OWNER";
  // Admin não cria Dono (trava da action); o menu nem oferece.
  const roleOptions = (Object.keys(TEAM_ROLE_LABELS) as TeamRoleKey[])
    .filter((role) => isOwner || role !== "OWNER")
    .map((role) => ({ value: role, label: TEAM_ROLE_LABELS[role] }));
  const activeUnits = units.filter((unit) => unit.active).map((unit) => ({ value: unit.id, label: unit.name }));
  const showUnits = activeUnits.length > 1;
  const unitsByUser = new Map<string, string[]>();
  for (const row of memberUnits) unitsByUser.set(row.userId, [...(unitsByUser.get(row.userId) ?? []), row.unitId]);
  const usersFull = limits.users.used >= limits.users.limit;

  return (
    <div className="w-full space-y-6">
      <PageHeader
        eyebrow="configurações"
        title="Equipe"
        hint="Cada pessoa entra com o próprio e-mail e senha. O papel define o que ela vê e faz; a unidade, de quais números ela atende as conversas."
        actions={<ButtonLink href="/configuracoes" variant="outline" size="sm">Voltar para Configurações</ButtonLink>}
        className="mb-2"
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardTitle
              hint="Desativar encerra as sessões da pessoa e devolve as conversas dela para a fila. O nome continua nas mensagens e no histórico."
              action={<span className="font-mono text-micro uppercase tracking-[0.15em] text-white/60">{limits.users.used} de {limits.users.limit}</span>}
            >
              Pessoas
            </CardTitle>
            <ul className="divide-y divide-white/5">
              {team.map((person) => (
                <MemberRow
                  key={person.id}
                  member={{
                    id: person.id,
                    name: person.name?.trim() || person.email,
                    email: person.email,
                    teamRole: person.teamRole,
                    active: person.active,
                    lastSeen: person.lastSeenAt ? relativeTime(person.lastSeenAt, now) : null,
                    deactivatedAt: person.deactivatedAt ? dateLabel(person.deactivatedAt) : null,
                    deactivationReason: person.deactivationReason,
                    unitIds: unitsByUser.get(person.id) ?? [],
                  }}
                  isSelf={person.id === member.userId}
                  canManage={isOwner || person.teamRole !== "OWNER"}
                  roleOptions={roleOptions}
                  units={showUnits ? activeUnits : []}
                />
              ))}
            </ul>
          </Card>

          {invitations.length > 0 && (
            <Card>
              <CardTitle hint="O link vale por 72 horas e uma vez só. Reenviar gera um link novo e o anterior deixa de valer.">
                Convites em aberto
              </CardTitle>
              <ul className="divide-y divide-white/5">
                {invitations.map((invitation) => (
                  <InvitationRow
                    key={invitation.id}
                    invitation={{
                      id: invitation.id,
                      email: invitation.email,
                      role: TEAM_ROLE_LABELS[invitation.teamRole],
                      expired: invitation.expiresAt <= now,
                      expiresAt: dateTimeLabel(invitation.expiresAt),
                      invitedBy: invitation.invitedByLabel,
                    }}
                  />
                ))}
              </ul>
            </Card>
          )}

          <Card>
            <CardTitle hint="Cada unidade tem os próprios números de WhatsApp e pode ter um agente próprio. Toda conta começa com a Unidade principal.">
              Unidades
            </CardTitle>
            <UnitsPanel
              units={units.map((unit) => ({ ...unit }))}
              agents={agents.map((agent) => ({ value: agent.id, label: agent.name }))}
              limitReached={limits.units.used >= limits.units.limit}
              limitText={limitLabel("units", limits.units.limit)}
            />
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardTitle hint="A pessoa recebe um e-mail com o link para criar a senha. Se o e-mail não sair, você copia o link aqui.">
              Convidar pessoa
            </CardTitle>
            {usersFull
              ? <p className="text-sm text-white/60">O plano da conta permite {limitLabel("users", limits.users.limit)}, e convites em aberto contam. Cancele um convite ou desative alguém, ou fale com o suporte para mudar de plano.</p>
              : <InviteForm roleOptions={roleOptions} units={showUnits ? activeUnits : []} />}
          </Card>

          <Card>
            <CardTitle hint="Definido pelo plano da conta. Para ir além, fale com o suporte.">Limites do plano</CardTitle>
            <ul className="space-y-2 text-sm text-white/70">
              <li>Pessoas na equipe: {limits.users.used} de {limits.users.limit}</li>
              <li>Unidades: {limits.units.used} de {limits.units.limit}</li>
              <li>Números de WhatsApp conectados: {limits.whatsappNumbers.used} de {limits.whatsappNumbers.limit}</li>
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
