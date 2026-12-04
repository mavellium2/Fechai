import type { TeamRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { extrasFor, hasPermission, whereCan, type Permission } from "@/lib/permissions";
import { discardAvatar } from "@/modules/account/avatar-store";
import { forgetSessionState, revokeSessions } from "@/modules/auth/session-state";
import { releaseConversationsOf } from "@/modules/crm/assignments";
import { transferCrmConversation } from "@/modules/crm/handoff-panel";
import { emailHasLogin, normalizeEmail } from "./invitations";
import { memberCrmWork, memberLinks } from "./links";
import { teamMemberWhere, teamWhere } from "./members";

/**
 * Gestão da equipe (SEG-06). As travas moram aqui, e não na tela:
 * - ninguém muda o próprio papel nem desativa a si mesmo;
 * - Admin não mexe em Dono e não promove ninguém a Dono;
 * - a conta nunca fica sem Dono ativo.
 * Mudar o papel, o e-mail ou desativar sobe a versão das sessões da pessoa
 * (SEG-04). Quem tem atendimento ou tarefa aberta no CRM só é desativado com
 * alguém assumindo (SEG-11), e nada é apagado: mensagens, trilha e atribuições
 * continuam apontando para a pessoa. Excluir só quem não tem vínculo nenhum.
 */

export type TeamActor = { userId: string; teamRole: string };

export type TeamProblem =
  | "not_found"
  | "self"
  | "admin_vs_owner"
  | "last_owner"
  | "already"
  | "owner_has_all"
  | "beyond_actor"
  | "needs_successor"
  | "bad_successor"
  | "linked"
  | "email_taken"
  | "affiliate_email";

export const TEAM_PROBLEM_MESSAGES: Record<TeamProblem, string> = {
  not_found: "Pessoa não encontrada nesta conta.",
  self: "Você não pode mudar o próprio cargo nem desativar o próprio acesso.",
  admin_vs_owner: "Só um Dono pode mudar o cargo ou o acesso de um Dono, ou tornar alguém Dono.",
  last_owner: "A conta precisa de pelo menos um Dono ativo.",
  already: "Nada mudou.",
  owner_has_all: "O Dono já pode tudo.",
  beyond_actor: "Você só pode dar permissões que você mesmo tem.",
  needs_successor: "Essa pessoa tem atendimentos ou tarefas abertas no CRM. Escolha quem vai assumir.",
  bad_successor: "Quem assume precisa ser outra pessoa ativa da equipe, com permissão para atender.",
  linked: "Essa pessoa tem histórico na conta e não pode ser excluída. Desative o acesso.",
  email_taken: "Este e-mail já tem login no fechai. Use outro.",
  affiliate_email: "Essa pessoa é afiliada: só ela pode mudar o próprio e-mail de acesso.",
};

/** A equipe inteira da conta, inclusive quem foi desativado (a tela Equipe). */
export async function listTeam(tenantId: string) {
  return prisma.user.findMany({
    where: teamWhere(tenantId),
    orderBy: [{ active: "desc" }, { createdAt: "asc" }],
    select: {
      id: true, name: true, email: true, avatarUrl: true, teamRole: true, extraPermissions: true, active: true, lastSeenAt: true,
      deactivatedAt: true, deactivationReason: true, createdAt: true,
    },
  });
}

async function findMember(tenantId: string, userId: string) {
  return prisma.user.findFirst({
    where: { id: userId, ...teamWhere(tenantId) },
    select: { id: true, name: true, email: true, teamRole: true, extraPermissions: true, active: true },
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
  // Papel novo começa sem extras: rebaixar alguém não pode deixar acesso sobrando.
  await prisma.user.updateMany({ where: { id: member.id, tenantId: input.tenantId }, data: { teamRole: input.teamRole, extraPermissions: [] } });
  await revokeSessions(input.tenantId, member.id);
  return { ok: true, before: member.teamRole, label: member.email };
}

/**
 * Permissões extras da pessoa, além do papel. Mesmas travas do papel (ninguém
 * mexe em si; Admin não mexe em Dono) e ninguém dá o que não tem.
 */
export async function setMemberPermissions(input: {
  tenantId: string;
  actor: TeamActor & { extraPermissions?: string[] };
  userId: string;
  permissions: readonly string[];
}): Promise<{ ok: true; before: Permission[]; after: Permission[]; label: string } | { ok: false; problem: TeamProblem }> {
  if (input.userId === input.actor.userId) return { ok: false, problem: "self" };
  const member = await findMember(input.tenantId, input.userId);
  if (!member) return { ok: false, problem: "not_found" };
  const owner = guardOwner(input.actor, member.teamRole);
  if (owner) return { ok: false, problem: owner };
  if (member.teamRole === "OWNER") return { ok: false, problem: "owner_has_all" };
  const before = extrasFor(member.teamRole, member.extraPermissions ?? []);
  const after = extrasFor(member.teamRole, input.permissions);
  if (before.join() === after.join()) return { ok: false, problem: "already" };
  if (after.some((permission) => !before.includes(permission) && !hasPermission(input.actor, permission))) {
    return { ok: false, problem: "beyond_actor" };
  }
  await prisma.user.updateMany({ where: { id: member.id, tenantId: input.tenantId }, data: { extraPermissions: after } });
  await revokeSessions(input.tenantId, member.id);
  return { ok: true, before, after, label: member.email };
}

/**
 * Nome e e-mail de outra pessoa da equipe (o próprio perfil é em Configurações).
 * E-mail é o login: trocar derruba as sessões, invalida links de redefinição
 * pendentes e desfaz o vínculo com o Google, que eram do e-mail antigo.
 */
export async function updateMemberProfile(input: {
  tenantId: string;
  actor: TeamActor;
  userId: string;
  name: string;
  email: string;
}): Promise<{ ok: true; changed: boolean; before: { nome: string | null; email: string }; after: { nome: string; email: string } } | { ok: false; problem: TeamProblem }> {
  if (input.userId === input.actor.userId) return { ok: false, problem: "self" };
  const member = await findMember(input.tenantId, input.userId);
  if (!member) return { ok: false, problem: "not_found" };
  const owner = guardOwner(input.actor, member.teamRole);
  if (owner) return { ok: false, problem: owner };

  const name = input.name.trim().slice(0, 120);
  const email = normalizeEmail(input.email);
  const emailChanged = email !== member.email;
  const before = { nome: member.name, email: member.email };
  const after = { nome: name, email };
  if (!emailChanged && name === (member.name ?? "")) return { ok: true, changed: false, before, after };

  if (emailChanged) {
    const affiliate = await prisma.user.findFirst({ where: { id: member.id, tenantId: input.tenantId }, select: { affiliate: { select: { id: true } } } });
    if (affiliate?.affiliate) return { ok: false, problem: "affiliate_email" };
    if (await emailHasLogin(email)) return { ok: false, problem: "email_taken" };
  }
  try {
    await prisma.user.updateMany({
      where: { id: member.id, tenantId: input.tenantId },
      data: { name, ...(emailChanged ? { email, googleId: null, googleLinkedAt: null } : {}) },
    });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") return { ok: false, problem: "email_taken" };
    throw error;
  }
  if (emailChanged) {
    await prisma.passwordResetToken.deleteMany({ where: { userId: member.id } });
    await revokeSessions(input.tenantId, member.id);
  }
  return { ok: true, changed: true, before, after };
}

export async function deactivateMember(input: {
  tenantId: string;
  actor: TeamActor;
  userId: string;
  reason: string;
  /** Quem assume os atendimentos e as tarefas abertas; obrigatório se houver. */
  successorId?: string | null;
  now?: Date;
}): Promise<{ ok: true; label: string; transferred: number; tasks: number; released: number; successor: string | null } | { ok: false; problem: TeamProblem }> {
  if (input.userId === input.actor.userId) return { ok: false, problem: "self" };
  const member = await findMember(input.tenantId, input.userId);
  if (!member) return { ok: false, problem: "not_found" };
  if (!member.active) return { ok: false, problem: "already" };
  const owner = guardOwner(input.actor, member.teamRole);
  if (owner) return { ok: false, problem: owner };
  if (member.teamRole === "OWNER" && (await otherActiveOwners(input.tenantId, member.id)) === 0) {
    return { ok: false, problem: "last_owner" };
  }

  const work = await memberCrmWork(input.tenantId, member.id);
  const hasWork = work.conversationIds.length > 0 || work.tasks > 0;
  let successor: { id: string; email: string } | null = null;
  if (hasWork) {
    if (!input.successorId) return { ok: false, problem: "needs_successor" };
    successor = input.successorId === member.id ? null : await prisma.user.findFirst({
      where: { id: input.successorId, ...teamMemberWhere(input.tenantId), ...whereCan("conversas:atender") },
      select: { id: true, email: true },
    });
    if (!successor) return { ok: false, problem: "bad_successor" };
  }

  // Desativa antes de passar adiante: inativo não recebe atendimento novo.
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

  let transferred = 0;
  let tasks = 0;
  if (successor) {
    for (const conversationId of work.conversationIds) {
      const result = await transferCrmConversation({
        tenantId: input.tenantId, conversationId, actorUserId: input.actor.userId,
        toUserId: successor.id, expectedUserId: member.id, via: "deactivation",
      });
      if (result.status === "transferred") transferred++;
    }
    tasks = (await prisma.leadTask.updateMany({
      where: { tenantId: input.tenantId, assignedUserId: member.id, completedAt: null },
      data: { assignedUserId: successor.id },
    })).count;
  }
  // Rede de segurança: o que não deu para passar adiante volta para a fila.
  const released = await releaseConversationsOf(input.tenantId, member.id, input.actor.userId);
  return { ok: true, label: member.email, transferred, tasks, released, successor: successor?.email ?? null };
}

/** Exclusão definitiva, só de quem não deixou nada para trás (ver `links.ts`). */
export async function deleteMember(input: {
  tenantId: string;
  actor: TeamActor;
  userId: string;
}): Promise<{ ok: true; label: string } | { ok: false; problem: TeamProblem }> {
  if (input.userId === input.actor.userId) return { ok: false, problem: "self" };
  const member = await findMember(input.tenantId, input.userId);
  if (!member) return { ok: false, problem: "not_found" };
  const owner = guardOwner(input.actor, member.teamRole);
  if (owner) return { ok: false, problem: owner };
  if (member.teamRole === "OWNER" && member.active && (await otherActiveOwners(input.tenantId, member.id)) === 0) {
    return { ok: false, problem: "last_owner" };
  }
  if ((await memberLinks(input.tenantId, member.id)).length > 0) return { ok: false, problem: "linked" };
  const photo = await prisma.user.findFirst({ where: { id: member.id, tenantId: input.tenantId }, select: { avatarUrl: true } });
  await prisma.user.deleteMany({ where: { id: member.id, tenantId: input.tenantId } });
  await forgetSessionState(member.id);
  await discardAvatar(photo?.avatarUrl);
  return { ok: true, label: member.email };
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
