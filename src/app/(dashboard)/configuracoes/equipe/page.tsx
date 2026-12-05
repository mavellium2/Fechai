import type { Metadata } from "next";
import { Info } from "lucide-react";
import { requirePagePermission } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { TEAM_ROLE_LABELS, hasPermission, type TeamRoleKey } from "@/lib/permissions";
import { dateLabel, dateTimeLabel, relativeTime } from "@/lib/format";
import { Card, CardTitle } from "@/components/ui/card";
import { listTeam } from "@/modules/team/manage";
import { listOpenInvitations } from "@/modules/team/invitations";
import { listUnits } from "@/modules/units/units";
import { limitLabel, teamLimits } from "@/modules/billing/team-limits";
import { AddMember } from "./AddMember";
import { TeamTable } from "./TeamTable";
import { InvitationRow } from "./InvitationRow";
import { RolesHelp } from "./RolesHelp";

export const metadata: Metadata = { title: "Equipe" };

/**
 * Tela Equipe (SEG-06/07): quem entra na conta, com que papel e em que
 * unidades (cadastradas em /configuracoes/unidades). As travas (último Dono,
 * Admin x Dono, a própria pessoa, limite do
 * plano) são do servidor; aqui os controles só refletem o que vai passar.
 */
export default async function EquipePage() {
  const { tenantId, member } = await requirePagePermission("usuarios:gerenciar");
  const now = new Date();
  const [team, invitations, units, memberUnits, limits] = await Promise.all([
    listTeam(tenantId),
    listOpenInvitations(tenantId),
    listUnits(tenantId),
    prisma.userUnit.findMany({ where: { tenantId }, select: { userId: true, unitId: true } }),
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
    <div className="w-full">
      <div className="space-y-4 lg:space-y-5">
          <Card className="settings-surface p-5 lg:p-6">
            <CardTitle
              hint="Cada pessoa entra com o próprio e-mail e senha, e o cargo define o que ela vê e faz. Desativar encerra as sessões da pessoa e passa os atendimentos e tarefas dela para quem você escolher. O nome continua nas mensagens e no histórico."
              action={
                <div className="flex flex-wrap items-center gap-4">
                  <RolesHelp className="flex items-center gap-1.5 text-sm font-medium text-iris panel:text-white">
                    <Info size={16} aria-hidden />
                    Entenda os cargos
                  </RolesHelp>
                  <span className="text-xs text-white/60">{limits.users.used} de {limits.users.limit} no plano</span>
                  <AddMember
                    roleOptions={roleOptions}
                    units={showUnits ? activeUnits : []}
                    full={usersFull ? `O plano da conta permite ${limitLabel("users", limits.users.limit)}, e convites em aberto contam. Cancele um convite ou desative alguém, ou fale com o suporte para mudar de plano.` : null}
                  />
                </div>
              }
            >
              Pessoas
            </CardTitle>
            <TeamTable
              members={team.map((person) => ({
                id: person.id,
                name: person.name?.trim() || person.email,
                email: person.email,
                avatarUrl: person.avatarUrl,
                teamRole: person.teamRole,
                extraPermissions: person.extraPermissions,
                active: person.active,
                lastSeen: person.lastSeenAt ? relativeTime(person.lastSeenAt, now) : null,
                deactivatedAt: person.deactivatedAt ? dateLabel(person.deactivatedAt) : null,
                deactivationReason: person.deactivationReason,
                unitIds: unitsByUser.get(person.id) ?? [],
                isSelf: person.id === member.userId,
                editable: person.id !== member.userId && (isOwner || person.teamRole !== "OWNER"),
                canAttend: hasPermission(person, "conversas:atender"),
              }))}
              roleOptions={roleOptions}
              units={showUnits ? activeUnits : []}
              actor={{ teamRole: member.teamRole, extraPermissions: member.extraPermissions }}
            />
          </Card>

          {invitations.length > 0 && (
            <Card className="settings-surface p-5 lg:p-6">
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

      </div>
    </div>
  );
}
