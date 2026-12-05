import type { TeamRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { whereCan, type Permission } from "@/lib/permissions";

/**
 * Quem é da equipe da clínica (SEG-03): login de cliente (não superadmin), que
 * usa o produto (não só afiliado) e está ativo. Fonte única para "assumir",
 * "transferir para", avisos e escalonamentos: antes cada tela repetia
 * `role: "OWNER", usesProduct: true`, e um desativado continuaria nas listas.
 */
export function teamMemberWhere(tenantId: string) {
  return { ...teamWhere(tenantId), active: true };
}

/**
 * A equipe inteira, inclusive quem foi desativado (SEG-06): a tela Equipe e as
 * ações dela, que reativam e mostram o histórico. Para quem atende, avisa ou
 * recebe conversa, use `teamMemberWhere`.
 */
export function teamWhere(tenantId: string) {
  return { tenantId, role: "OWNER" as const, usesProduct: true };
}

export type TeamMember = { id: string; name: string | null; email: string; teamRole: TeamRole };

const MEMBER_SELECT = { id: true, name: true, email: true, teamRole: true } as const;

/** A equipe ativa, opcionalmente só alguns papéis (ex.: Dono e Admin para escalonamento). */
export async function listTeamMembers(
  tenantId: string,
  options: { teamRoles?: readonly TeamRole[]; can?: Permission } = {},
): Promise<TeamMember[]> {
  return prisma.user.findMany({
    where: {
      ...teamMemberWhere(tenantId),
      ...(options.teamRoles ? { teamRole: { in: [...options.teamRoles] } } : {}),
      ...(options.can ? whereCan(options.can) : {}),
    },
    orderBy: { email: "asc" },
    select: MEMBER_SELECT,
  });
}

/** A pessoa, se for da equipe ativa desta conta; senão `null`. */
export async function findTeamMember(
  tenantId: string,
  userId: string,
  options: { teamRoles?: readonly TeamRole[] } = {},
): Promise<TeamMember | null> {
  return prisma.user.findFirst({
    where: { id: userId, ...teamMemberWhere(tenantId), ...(options.teamRoles ? { teamRole: { in: [...options.teamRoles] } } : {}) },
    select: MEMBER_SELECT,
  });
}

/** Nome para mostrar: o nome, ou o e-mail quando a pessoa não preencheu. */
export function memberLabel(member: { name: string | null; email: string }): string {
  return member.name?.trim() || member.email;
}

/** Quem decide pela conta: Dono e Admin (escalonamentos e avisos à gestão). */
export const MANAGER_ROLES = ["OWNER", "ADMIN"] as const satisfies readonly TeamRole[];
