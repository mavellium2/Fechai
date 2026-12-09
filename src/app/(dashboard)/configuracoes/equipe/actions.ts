"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import bcrypt from "bcryptjs";
import type { TeamRole } from "@prisma/client";
import { requirePermission, isTeamRole } from "@/lib/session";
import { payloadTooLarge, rateLimit } from "@/lib/rate-limit";
import { appBaseUrl } from "@/lib/app-url";
import { isMailConfigured, sendMail } from "@/lib/mail";
import { prisma } from "@/lib/prisma";
import { BCRYPT_COST } from "@/lib/password";
import { strongPassword } from "@/lib/password-schema";
import { CREATE_MEMBER_PROBLEM_MESSAGES, createMember } from "@/modules/team/create";
import { PERMISSIONS, TEAM_ROLE_LABELS, type Permission } from "@/lib/permissions";
import { recordAudit } from "@/modules/audit/log";
import {
  buildInvitationEmail,
  createInvitation,
  INVITE_PROBLEM_MESSAGES,
  renewInvitation,
  revokeInvitation,
} from "@/modules/team/invitations";
import {
  changeMemberRole,
  deactivateMember,
  deleteMember,
  reactivateMember,
  setMemberPermissions,
  TEAM_PROBLEM_MESSAGES,
  updateMemberProfile,
  type TeamProblem,
} from "@/modules/team/manage";
import { memberCrmWork, memberLinks } from "@/modules/team/links";
import { teamLimitProblem } from "@/modules/billing/team-limits";
import { teamWhere } from "@/modules/team/members";
import {
  createUnit,
  setMemberUnits,
  setUnitActive,
  UNIT_PROBLEM_MESSAGES,
  updateUnit,
} from "@/modules/units/units";

/**
 * Tela Equipe (SEG-06): adicionar, convidar, reenviar e cancelar convite,
 * editar, desativar, reativar e excluir. Toda action confere `usuarios:gerenciar`; as travas
 * (último Dono, Admin x Dono, a própria pessoa) moram em `modules/team/manage`.
 */

type Result = {
  ok: boolean;
  error?: string;
  info?: string;
  code?: "validation" | "forbidden" | "server";
  /** Link do convite, para copiar quando o e-mail não sair. */
  inviteUrl?: string;
};

const UNIT_ID = /^[A-Za-z0-9_-]{1,64}$/;

const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().email("Informe um e-mail válido."),
  teamRole: z.string().refine(isTeamRole, "Escolha o cargo da pessoa."),
});

// O menu de várias unidades manda um campo só, separado por vírgula.
function unitIdsOf(formData: FormData) {
  return formData.getAll("unitIds").flatMap((value) => String(value).split(",")).filter((id) => UNIT_ID.test(id)).slice(0, 50);
}

function actorLabel(session: { user: { email?: string | null; name?: string | null; id: string } }) {
  return session.user.name?.trim() || session.user.email || "Alguém da equipe";
}

async function sendInvite(tenantId: string, input: { email: string; teamRole: TeamRole; token: string; invitedBy: string }) {
  const inviteUrl = `${await appBaseUrl()}/convite/${input.token}`;
  if (!isMailConfigured()) return { inviteUrl, sent: false };
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } });
  const mail = buildInvitationEmail({ clinicName: tenant?.name ?? "sua clínica", invitedBy: input.invitedBy, teamRole: input.teamRole, acceptUrl: inviteUrl });
  const result = await sendMail({ to: input.email, subject: mail.subject, html: mail.html, text: mail.text });
  return { inviteUrl, sent: result.ok };
}

export async function inviteMemberAction(_prev: Result | null, formData: FormData): Promise<Result> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };
  const { tenantId, session, member } = await requirePermission("usuarios:gerenciar");

  const parsed = inviteSchema.safeParse({ email: formData.get("email"), teamRole: formData.get("teamRole") });
  if (!parsed.success) return { ok: false, code: "validation", error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const teamRole = parsed.data.teamRole as TeamRole;
  if (teamRole === "OWNER" && member.teamRole !== "OWNER") {
    return { ok: false, code: "forbidden", error: TEAM_PROBLEM_MESSAGES.admin_vs_owner };
  }
  if (!(await rateLimit("team:invite", tenantId, 30, 3_600)).allowed) {
    return { ok: false, code: "validation", error: "Muitos convites em pouco tempo. Tente de novo em uma hora." };
  }
  const limit = await teamLimitProblem(tenantId, "users");
  if (limit) return { ok: false, code: "validation", error: limit };

  const unitIds = unitIdsOf(formData);
  const created = await createInvitation({
    tenantId,
    email: parsed.data.email,
    teamRole,
    unitIds,
    invitedBy: { id: member.actorUserId, label: actorLabel(session) },
  });
  if (!created.ok) return { ok: false, code: "validation", error: INVITE_PROBLEM_MESSAGES[created.problem] };

  const delivery = await sendInvite(tenantId, { email: parsed.data.email, teamRole, token: created.token, invitedBy: actorLabel(session) });
  await recordAudit({
    event: "team.invited",
    target: { type: "Invitation", id: created.id, label: parsed.data.email },
    after: { cargo: TEAM_ROLE_LABELS[teamRole] },
    meta: { emailEnviado: delivery.sent },
  });
  revalidatePath("/configuracoes", "layout");
  return delivery.sent
    ? { ok: true, info: `Convite enviado para ${parsed.data.email}. Se preferir, mande também o link.`, inviteUrl: delivery.inviteUrl }
    : { ok: true, info: "Convite criado, mas o e-mail não saiu. Copie o link e mande para a pessoa.", inviteUrl: delivery.inviteUrl };
}

const newMemberSchema = inviteSchema.extend({
  name: z.string().trim().min(2, "Informe o nome da pessoa.").max(120, "O nome passa de 120 caracteres."),
  password: strongPassword(),
});

/** Adicionar usuário direto, com senha temporária que a pessoa troca ao entrar. */
export async function createMemberAction(_prev: Result | null, formData: FormData): Promise<Result> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };
  const { tenantId, member } = await requirePermission("usuarios:gerenciar");

  const parsed = newMemberSchema.safeParse({
    name: formData.get("name") ?? "",
    email: formData.get("email") ?? "",
    teamRole: formData.get("teamRole") ?? "",
    password: formData.get("password") ?? "",
  });
  if (!parsed.success) return { ok: false, code: "validation", error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const teamRole = parsed.data.teamRole as TeamRole;
  if (teamRole === "OWNER" && member.teamRole !== "OWNER") {
    return { ok: false, code: "forbidden", error: TEAM_PROBLEM_MESSAGES.admin_vs_owner };
  }
  if (!(await rateLimit("team:create", tenantId, 30, 3_600)).allowed) {
    return { ok: false, code: "validation", error: "Muitos usuários criados em pouco tempo. Tente de novo em uma hora." };
  }
  const limit = await teamLimitProblem(tenantId, "users");
  if (limit) return { ok: false, code: "validation", error: limit };

  const created = await createMember({
    tenantId,
    email: parsed.data.email,
    name: parsed.data.name,
    teamRole,
    unitIds: unitIdsOf(formData),
    passwordHash: await bcrypt.hash(parsed.data.password, BCRYPT_COST),
  });
  if (!created.ok) return { ok: false, code: "validation", error: CREATE_MEMBER_PROBLEM_MESSAGES[created.problem] };

  // A senha nunca vai para a trilha.
  await recordAudit({
    event: "team.member_added",
    target: { type: "User", id: created.userId, label: created.email },
    after: { cargo: TEAM_ROLE_LABELS[teamRole] },
  });
  revalidatePath("/configuracoes", "layout");
  return { ok: true, info: `Usuário ${created.email} criado.` };
}

export async function resendInvitationAction(id: string): Promise<Result> {
  const { tenantId, session } = await requirePermission("usuarios:gerenciar");
  const renewed = await renewInvitation(tenantId, id);
  if (!renewed) return { ok: false, error: "Convite não encontrado ou já usado." };
  const delivery = await sendInvite(tenantId, { email: renewed.email, teamRole: renewed.teamRole, token: renewed.token, invitedBy: actorLabel(session) });
  await recordAudit({ event: "team.invite_resent", target: { type: "Invitation", id, label: renewed.email }, meta: { emailEnviado: delivery.sent } });
  revalidatePath("/configuracoes", "layout");
  return delivery.sent
    ? { ok: true, info: `Convite reenviado para ${renewed.email}. O link anterior deixou de valer.` }
    : { ok: true, info: "Convite renovado, mas o e-mail não saiu. Copie o link e mande para a pessoa.", inviteUrl: delivery.inviteUrl };
}

export async function revokeInvitationAction(id: string): Promise<Result> {
  const { tenantId } = await requirePermission("usuarios:gerenciar");
  const invitation = await prisma.invitation.findFirst({ where: { id, tenantId }, select: { email: true } });
  if (!invitation || !(await revokeInvitation(tenantId, id))) return { ok: false, error: "Convite não encontrado ou já usado." };
  await recordAudit({ event: "team.invite_revoked", target: { type: "Invitation", id, label: invitation.email } });
  revalidatePath("/configuracoes", "layout");
  return { ok: true, info: "Convite cancelado. O link deixou de valer." };
}

const memberSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome da pessoa.").max(120, "O nome passa de 120 caracteres."),
  email: z.string().trim().toLowerCase().email("Informe um e-mail válido."),
  teamRole: z.string().refine(isTeamRole, "Escolha um cargo válido."),
  permissions: z.array(z.string().max(64)).max(50),
  unitIds: z.array(z.string().regex(UNIT_ID)).max(50),
});

function refused(problem: TeamProblem): Result {
  return { ok: false, code: problem === "admin_vs_owner" || problem === "beyond_actor" ? "forbidden" : "validation", error: TEAM_PROBLEM_MESSAGES[problem] };
}

/**
 * Salva a ficha de uma pessoa (o modal da tela Equipe): dados, papel,
 * permissões extras e unidades. Cada parte só grava, e só vai para a trilha, se
 * mudou. As travas são as de `modules/team/manage`.
 */
export async function updateMemberAction(userId: string, input: z.input<typeof memberSchema>): Promise<Result> {
  const { tenantId, member } = await requirePermission("usuarios:gerenciar");
  const parsed = memberSchema.safeParse(input);
  if (!parsed.success) return { ok: false, code: "validation", error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const teamRole = parsed.data.teamRole as TeamRole;
  const actor = { userId: member.userId, teamRole: member.teamRole };
  if (teamRole === "OWNER" && member.teamRole !== "OWNER") return refused("admin_vs_owner");

  const profile = await updateMemberProfile({ tenantId, actor, userId, name: parsed.data.name, email: parsed.data.email });
  if (!profile.ok) return refused(profile.problem);
  const target = { type: "User", id: userId, label: profile.after.email };
  if (profile.changed) {
    await recordAudit({ event: "team.member_updated", target, before: profile.before, after: profile.after });
  }

  const role = await changeMemberRole({ tenantId, actor, userId, teamRole });
  if (role.ok) {
    await recordAudit({ event: "team.role_changed", target, before: { cargo: TEAM_ROLE_LABELS[role.before] }, after: { cargo: TEAM_ROLE_LABELS[teamRole] } });
  } else if (role.problem !== "already") return refused(role.problem);

  if (teamRole !== "OWNER") {
    const extras = await setMemberPermissions({
      tenantId, actor: { ...actor, extraPermissions: member.extraPermissions }, userId, permissions: parsed.data.permissions,
    });
    if (extras.ok) {
      const names = (list: Permission[]) => list.map((key) => PERMISSIONS[key]).join("; ") || "nenhuma";
      await recordAudit({ event: "team.permissions_changed", target, before: { extras: names(extras.before) }, after: { extras: names(extras.after) } });
    } else if (extras.problem !== "already") return refused(extras.problem);
  }

  // Dono e Admin veem todas as unidades: para eles a marcação não muda nada.
  if (teamRole === "AGENT" || teamRole === "VIEWER") {
    const current = (await prisma.userUnit.findMany({ where: { tenantId, userId }, select: { unitId: true } })).map((row) => row.unitId);
    const chosen = [...new Set(parsed.data.unitIds)];
    if (current.length !== chosen.length || chosen.some((id) => !current.includes(id))) {
      await setMemberUnits(tenantId, userId, chosen);
      await recordAudit({ event: "team.units_changed", target, after: { unidades: chosen.length || "todas" } });
      revalidatePath("/conversas");
    }
  }
  revalidatePath("/configuracoes", "layout");
  return { ok: true, info: "Dados da pessoa salvos." };
}

/** O que a pessoa tem preso a ela, para o modal de desativar ou excluir. */
export async function memberTiesAction(userId: string) {
  const { tenantId } = await requirePermission("usuarios:gerenciar");
  const target = UNIT_ID.test(userId) ? await prisma.user.findFirst({ where: { id: userId, ...teamWhere(tenantId) }, select: { id: true } }) : null;
  if (!target) return { ok: false as const, error: TEAM_PROBLEM_MESSAGES.not_found };
  const [work, links] = await Promise.all([memberCrmWork(tenantId, userId), memberLinks(tenantId, userId)]);
  return { ok: true as const, conversations: work.conversationIds.length, tasks: work.tasks, links };
}

const reasonSchema = z.string().trim().min(3, "Diga o motivo, para o histórico.").max(300, "O motivo passa de 300 caracteres.");

const count = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`;

export async function deactivateMemberAction(userId: string, reason: string, successorId: string | null): Promise<Result> {
  const { tenantId, member } = await requirePermission("usuarios:gerenciar");
  const parsed = reasonSchema.safeParse(reason);
  if (!parsed.success) return { ok: false, code: "validation", error: parsed.error.issues[0]?.message ?? "Motivo inválido." };
  const result = await deactivateMember({ tenantId, actor: { userId: member.userId, teamRole: member.teamRole }, userId, reason: parsed.data, successorId });
  if (!result.ok) return refused(result.problem);
  // O motivo é texto livre: fica no usuário, não na trilha.
  await recordAudit({
    event: "team.deactivated",
    target: { type: "User", id: userId, label: result.label },
    meta: { atendimentosTransferidos: result.transferred, tarefasTransferidas: result.tasks, conversasDevolvidas: result.released, assumiu: result.successor },
  });
  revalidatePath("/configuracoes", "layout");
  revalidatePath("/conversas");
  revalidatePath("/crm");
  const moved = [
    result.transferred ? count(result.transferred, "atendimento", "atendimentos") : null,
    result.tasks ? count(result.tasks, "tarefa", "tarefas") : null,
  ].filter(Boolean).join(" e ");
  const queued = result.released ? ` ${count(result.released, "conversa voltou", "conversas voltaram")} para a fila.` : "";
  return { ok: true, info: `Acesso desativado.${moved ? ` Transferido para ${result.successor}: ${moved}.` : ""}${queued}` };
}

export async function deleteMemberAction(userId: string): Promise<Result> {
  const { tenantId, member } = await requirePermission("usuarios:gerenciar");
  const result = await deleteMember({ tenantId, actor: { userId: member.userId, teamRole: member.teamRole }, userId });
  if (!result.ok) return refused(result.problem);
  await recordAudit({ event: "team.member_deleted", target: { type: "User", id: userId, label: result.label } });
  revalidatePath("/configuracoes", "layout");
  return { ok: true, info: `Usuário ${result.label} excluído.` };
}

export async function reactivateMemberAction(userId: string): Promise<Result> {
  const { tenantId, member } = await requirePermission("usuarios:gerenciar");
  const limit = await teamLimitProblem(tenantId, "users");
  if (limit) return { ok: false, code: "validation", error: limit };
  const result = await reactivateMember({ tenantId, actor: { userId: member.userId, teamRole: member.teamRole }, userId });
  if (!result.ok) return { ok: false, code: result.problem === "admin_vs_owner" ? "forbidden" : "validation", error: TEAM_PROBLEM_MESSAGES[result.problem] };
  await recordAudit({ event: "team.reactivated", target: { type: "User", id: userId, label: result.label } });
  revalidatePath("/configuracoes", "layout");
  return { ok: true, info: "Acesso reativado. A pessoa já pode entrar." };
}

const unitSchema = z.object({
  name: z.string().trim().min(1, "Dê um nome à unidade.").max(80, "O nome passa de 80 caracteres."),
  agentId: z.string().trim().max(64).optional(),
  clinicorpBusinessId: z.string().trim().max(32).optional(),
});

function unitInput(formData: FormData) {
  return unitSchema.safeParse({
    name: formData.get("name") ?? "",
    agentId: formData.get("agentId") || undefined,
    clinicorpBusinessId: formData.get("clinicorpBusinessId") || undefined,
  });
}

export async function createUnitAction(_prev: Result | null, formData: FormData): Promise<Result> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };
  const { tenantId } = await requirePermission("usuarios:gerenciar");
  const parsed = unitInput(formData);
  if (!parsed.success) return { ok: false, code: "validation", error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const limit = await teamLimitProblem(tenantId, "units");
  if (limit) return { ok: false, code: "validation", error: limit };
  const created = await createUnit(tenantId, parsed.data);
  if (!created.ok) return { ok: false, code: "validation", error: UNIT_PROBLEM_MESSAGES[created.problem] };
  await recordAudit({ event: "unit.created", target: { type: "Unit", id: created.unit.id, label: created.unit.name } });
  revalidatePath("/configuracoes", "layout");
  revalidatePath("/integracoes");
  return { ok: true, info: `Unidade "${created.unit.name}" criada. Conecte o número dela em Integrações.` };
}

export async function updateUnitAction(_prev: Result | null, formData: FormData): Promise<Result> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };
  const { tenantId } = await requirePermission("usuarios:gerenciar");
  const unitId = String(formData.get("unitId") ?? "");
  if (!UNIT_ID.test(unitId)) return { ok: false, code: "validation", error: UNIT_PROBLEM_MESSAGES.not_found };
  const parsed = unitInput(formData);
  if (!parsed.success) return { ok: false, code: "validation", error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const updated = await updateUnit(tenantId, unitId, parsed.data);
  if (!updated.ok) return { ok: false, code: "validation", error: UNIT_PROBLEM_MESSAGES[updated.problem] };
  await recordAudit({ event: "unit.updated", target: { type: "Unit", id: unitId, label: parsed.data.name } });
  revalidatePath("/configuracoes", "layout");
  revalidatePath("/integracoes");
  return { ok: true, info: "Unidade atualizada." };
}

/** Desativar não mexe nos números da unidade; reativar conta no limite do plano. */
export async function setUnitActiveAction(unitId: string, active: boolean): Promise<Result> {
  const { tenantId } = await requirePermission("usuarios:gerenciar");
  if (!UNIT_ID.test(unitId)) return { ok: false, code: "validation", error: UNIT_PROBLEM_MESSAGES.not_found };
  if (active) {
    const limit = await teamLimitProblem(tenantId, "units");
    if (limit) return { ok: false, code: "validation", error: limit };
  }
  const unit = await prisma.unit.findFirst({ where: { id: unitId, tenantId }, select: { name: true, active: true } });
  if (!unit) return { ok: false, code: "validation", error: UNIT_PROBLEM_MESSAGES.not_found };
  if (unit.active === active) return { ok: true, info: "Nada mudou." };
  const result = await setUnitActive(tenantId, unitId, active);
  if (!result.ok) return { ok: false, code: "validation", error: UNIT_PROBLEM_MESSAGES[result.problem] };
  await recordAudit({ event: active ? "unit.reactivated" : "unit.deactivated", target: { type: "Unit", id: unitId, label: unit.name } });
  revalidatePath("/configuracoes", "layout");
  revalidatePath("/integracoes");
  return { ok: true, info: active ? "Unidade reativada." : "Unidade desativada. Os números dela continuam conectados." };
}
