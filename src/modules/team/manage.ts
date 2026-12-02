import type { TeamRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { revokeSessions } from "@/modules/auth/session-state";
import { releaseConversationsOf } from "@/modules/crm/assignments";
import { teamMemberWhere, teamWhere } from "./members";

/**
 * Gestão da equipe (SEG-06). As travas moram aqui, e não na tela:
 * - ninguém muda o próprio papel nem desativa a si mesmo;
 * - Admin não mexe em Dono e não promove ninguém a Dono;
 * - a conta nunca fica sem Dono ativo.
 * Mudar o papel ou desativar sobe a versão das sessões da pessoa (SEG-04), e
 * desativar devolve as conversas dela para a fila (SEG-11). Nada é apagado:
 * mensagens, trilha e atribuições continuam apontando para a pessoa.
 */

export type TeamActor = { userId: string; teamRole: string };

export type TeamProblem =
  | "not_found"
  | "self"
  | "admin_vs_owner"
  | "last_owner"
  | "already";

export const TEAM_PROBLEM_MESSAGES: Record<TeamProblem, string> = {
  not_found: "Pessoa não encontrada nesta conta.",
  self: "Você não pode mudar o próprio papel nem desativar o próprio acesso.",
  admin_vs_owner: "Só um Dono pode mudar o papel ou o acesso de um Dono, ou tornar alguém Dono.",
  last_owner: "A conta precisa de pelo menos um Dono ativo.",
  already: "Nada mudou.",
};

/** A equipe inteira da conta, inclusive quem foi desativado (a tela Equipe). */
export async function listTeam(tenantId: string) {
  return prisma.user.findMany({
    where: teamWhere(tenantId),
    orderBy: [{ active: "desc" }, { createdAt: "asc" }],
    select: {
      id: true, name: true, email: true, teamRole: true, active: true, lastSeenAt: true,
      deactivatedAt: true, deactivationReason: true, createdAt: true,
    },
  });
}

async function findMember(tenantId: string, userId: string) {
  return prisma.user.findFirst({
    where: { id: userId, ...teamWhere(tenantId) },
    select: { id: true, name: true, email: true, teamRole: true, active: true },
  });
}

async function otherActiveOwners(tenantId: string, exceptUserId: string): Promise<number> {
  return prisma.user.count({
    where: { ...teamMemberWhere(tenantId), teamRole: "OWNER", id: { not: exceptUserId } },
  });
}

/** Admin não mexe em Dono nem cria Dono. Dono pode tudo (fora as outras travas). */
function guardOwner(actor: TeamActor, targetRole: TeamRole, nextRole?: TeamRole): TeamProblem | null {
  if (actor.teamRole === "OWNER") return null;
  if (targetRole === "OWNER" || nextRole === "OWNER") return "admin_vs_owner";
  return null;
}

export async function changeMemberRole(input: {
  tenantId: string;
  actor: TeamActor;
  userId: string;
  teamRole: TeamRole;
}): Promise<{ ok: true; before: TeamRole; label: string } | { ok: false; problem: TeamProblem }> {
  if (input.userId === input.actor.userId) return { ok: false, problem: "self" };
  const member = await findMember(input.tenantId, input.userId);
  if (!member) return { ok: false, problem: "not_found" };
  if (member.teamRole === input.teamRole) return { ok: false, problem: "already" };
  const owner = guardOwner(input.actor, member.teamRole, input.teamRole);
  if (owner) return { ok: false, problem: owner };
  if (member.teamRole === "OWNER" && member.active && (await otherActiveOwners(input.tenantId, member.id)) === 0) {
    return { ok: false, problem: "last_owner" };
  }
  await prisma.user.updateMany({ where: { id: member.id, tenantId: input.tenantId }, data: { teamRole: input.teamRole } });
  await revokeSessions(input.tenantId, member.id);
  return { ok: true, before: member.teamRole, label: member.email };
}

export async function deactivateMember(input: {
  tenantId: string;
  actor: TeamActor;
  userId: string;
  reason: string;
  now?: Date;
}): Promise<{ ok: true; label: string; released: number } | { ok: false; problem: TeamProblem }> {
  if (input.userId === input.actor.userId) return { ok: false, problem: "self" };
  const member = await findMember(input.tenantId, input.userId);
  if (!member) return { ok: false, problem: "not_found" };
  if (!member.active) return { ok: false, problem: "already" };
  const owner = guardOwner(input.actor, member.teamRole);
  if (owner) return { ok: false, problem: owner };
  if (member.teamRole === "OWNER" && (await otherActiveOwners(input.tenantId, member.id)) === 0) {
    return { ok: false, problem: "last_owner" };
  }
  await prisma.user.updateMany({
    where: { id: member.id, tenantId: input.tenantId, active: true },
    data: {
      active: false,
      deactivatedAt: input.now ?? new Date(),
      deactivatedById: input.actor.userId,
      deactivationReason: input.reason.trim().slice(0, 300) || null,
    },
  });
  await revokeSessions(input.tenantId, member.id);
  const released = await releaseConversationsOf(input.tenantId, member.id, input.actor.userId);
  return { ok: true, label: member.email, released };
}

export async function reactivateMember(input: {
  tenantId: string;
  actor: TeamActor;
  userId: string;
}): Promise<{ ok: true; label: string } | { ok: false; problem: TeamProblem }> {
  if (input.userId === input.actor.userId) return { ok: false, problem: "self" };
  const member = await findMember(input.tenantId, input.userId);
  if (!member) return { ok: false, problem: "not_found" };
  if (member.active) return { ok: false, problem: "already" };
  const owner = guardOwner(input.actor, member.teamRole);
  if (owner) return { ok: false, problem: owner };
  await prisma.user.updateMany({
    where: { id: member.id, tenantId: input.tenantId, active: false },
    data: { active: true, deactivatedAt: null, deactivatedById: null, deactivationReason: null },
  });
  return { ok: true, label: member.email };
}
