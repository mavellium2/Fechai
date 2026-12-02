"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { TeamRole } from "@prisma/client";
import { requirePermission, isTeamRole } from "@/lib/session";
import { payloadTooLarge, rateLimit } from "@/lib/rate-limit";
import { appBaseUrl } from "@/lib/app-url";
import { isMailConfigured, sendMail } from "@/lib/mail";
import { prisma } from "@/lib/prisma";
import { TEAM_ROLE_LABELS } from "@/lib/permissions";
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
  reactivateMember,
  TEAM_PROBLEM_MESSAGES,
} from "@/modules/team/manage";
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
 * Tela Equipe (SEG-06): convidar, reenviar e cancelar convite, mudar papel,
 * desativar e reativar. Toda action confere `usuarios:gerenciar`; as travas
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
  teamRole: z.string().refine(isTeamRole, "Escolha o papel da pessoa."),
});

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

  // O menu de várias unidades manda um campo só, separado por vírgula.
  const unitIds = formData.getAll("unitIds").flatMap((value) => String(value).split(",")).filter((id) => UNIT_ID.test(id)).slice(0, 50);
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
    after: { papel: TEAM_ROLE_LABELS[teamRole] },
    meta: { emailEnviado: delivery.sent },
  });
  revalidatePath("/configuracoes/equipe");
  return delivery.sent
    ? { ok: true, info: `Convite enviado para ${parsed.data.email}.` }
    : { ok: true, info: "Convite criado, mas o e-mail não saiu. Copie o link e mande para a pessoa.", inviteUrl: delivery.inviteUrl };
}

export async function resendInvitationAction(id: string): Promise<Result> {
  const { tenantId, session } = await requirePermission("usuarios:gerenciar");
  const renewed = await renewInvitation(tenantId, id);
  if (!renewed) return { ok: false, error: "Convite não encontrado ou já usado." };
  const delivery = await sendInvite(tenantId, { email: renewed.email, teamRole: renewed.teamRole, token: renewed.token, invitedBy: actorLabel(session) });
  await recordAudit({ event: "team.invite_resent", target: { type: "Invitation", id, label: renewed.email }, meta: { emailEnviado: delivery.sent } });
  revalidatePath("/configuracoes/equipe");
  return delivery.sent
    ? { ok: true, info: `Convite reenviado para ${renewed.email}. O link anterior deixou de valer.` }
    : { ok: true, info: "Convite renovado, mas o e-mail não saiu. Copie o link e mande para a pessoa.", inviteUrl: delivery.inviteUrl };
}

export async function revokeInvitationAction(id: string): Promise<Result> {
  const { tenantId } = await requirePermission("usuarios:gerenciar");
  const invitation = await prisma.invitation.findFirst({ where: { id, tenantId }, select: { email: true } });
  if (!invitation || !(await revokeInvitation(tenantId, id))) return { ok: false, error: "Convite não encontrado ou já usado." };
  await recordAudit({ event: "team.invite_revoked", target: { type: "Invitation", id, label: invitation.email } });
  revalidatePath("/configuracoes/equipe");
  return { ok: true, info: "Convite cancelado. O link deixou de valer." };
}

export async function changeMemberRoleAction(userId: string, teamRole: string): Promise<Result> {
  const { tenantId, member } = await requirePermission("usuarios:gerenciar");
  if (!isTeamRole(teamRole)) return { ok: false, code: "validation", error: "Escolha um papel válido." };
  const result = await changeMemberRole({ tenantId, actor: { userId: member.userId, teamRole: member.teamRole }, userId, teamRole });
  if (!result.ok) return { ok: false, code: result.problem === "admin_vs_owner" ? "forbidden" : "validation", error: TEAM_PROBLEM_MESSAGES[result.problem] };
  await recordAudit({
    event: "team.role_changed",
    target: { type: "User", id: userId, label: result.label },
    before: { papel: TEAM_ROLE_LABELS[result.before] },
    after: { papel: TEAM_ROLE_LABELS[teamRole] },
  });
  revalidatePath("/configuracoes/equipe");
  return { ok: true, info: `Papel alterado para ${TEAM_ROLE_LABELS[teamRole]}. A pessoa precisa entrar de novo.` };
}

const reasonSchema = z.string().trim().min(3, "Diga o motivo, para o histórico.").max(300, "O motivo passa de 300 caracteres.");

export async function deactivateMemberAction(userId: string, reason: string): Promise<Result> {
  const { tenantId, member } = await requirePermission("usuarios:gerenciar");
  const parsed = reasonSchema.safeParse(reason);
  if (!parsed.success) return { ok: false, code: "validation", error: parsed.error.issues[0]?.message ?? "Motivo inválido." };
  const result = await deactivateMember({ tenantId, actor: { userId: member.userId, teamRole: member.teamRole }, userId, reason: parsed.data });
  if (!result.ok) return { ok: false, code: result.problem === "admin_vs_owner" ? "forbidden" : "validation", error: TEAM_PROBLEM_MESSAGES[result.problem] };
  // O motivo é texto livre: fica no usuário, não na trilha.
  await recordAudit({ event: "team.deactivated", target: { type: "User", id: userId, label: result.label }, meta: { conversasDevolvidas: result.released } });
  revalidatePath("/configuracoes/equipe");
  revalidatePath("/conversas");
  return {
    ok: true,
    info: result.released
      ? `Acesso desativado. ${result.released === 1 ? "1 conversa voltou" : `${result.released} conversas voltaram`} para a fila.`
      : "Acesso desativado. As sessões abertas da pessoa foram encerradas.",
  };
}

export async function reactivateMemberAction(userId: string): Promise<Result> {
  const { tenantId, member } = await requirePermission("usuarios:gerenciar");
  const limit = await teamLimitProblem(tenantId, "users");
  if (limit) return { ok: false, code: "validation", error: limit };
  const result = await reactivateMember({ tenantId, actor: { userId: member.userId, teamRole: member.teamRole }, userId });
  if (!result.ok) return { ok: false, code: result.problem === "admin_vs_owner" ? "forbidden" : "validation", error: TEAM_PROBLEM_MESSAGES[result.problem] };
  await recordAudit({ event: "team.reactivated", target: { type: "User", id: userId, label: result.label } });
  revalidatePath("/configuracoes/equipe");
  return { ok: true, info: "Acesso reativado. A pessoa já pode entrar." };
}

/**
 * Unidades em que a pessoa atua (SEG-07). Vale para Atendente e Visualizador:
 * Dono e Admin veem todas as unidades, marcadas ou não. Nenhuma marcada = todas.
 */
export async function setMemberUnitsAction(userId: string, unitIds: string[]): Promise<Result> {
  const { tenantId } = await requirePermission("usuarios:gerenciar");
  if (!UNIT_ID.test(userId)) return { ok: false, code: "validation", error: "Pessoa não encontrada nesta conta." };
  const target = await prisma.user.findFirst({ where: { id: userId, ...teamWhere(tenantId) }, select: { name: true, email: true } });
  if (!target) return { ok: false, code: "validation", error: "Pessoa não encontrada nesta conta." };
  const chosen = [...new Set(unitIds.filter((id) => UNIT_ID.test(id)))].slice(0, 50);
  await setMemberUnits(tenantId, userId, chosen);
  await recordAudit({
    event: "team.units_changed",
    target: { type: "User", id: userId, label: target.name?.trim() || target.email },
    after: { unidades: chosen.length || "todas" },
  });
  revalidatePath("/configuracoes/equipe");
  revalidatePath("/conversas");
  return { ok: true, info: chosen.length ? "Unidades da pessoa atualizadas." : "A pessoa passa a ver todas as unidades." };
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
  revalidatePath("/configuracoes/equipe");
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
  revalidatePath("/configuracoes/equipe");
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
  revalidatePath("/configuracoes/equipe");
  revalidatePath("/integracoes");
  return { ok: true, info: active ? "Unidade reativada." : "Unidade desativada. Os números dela continuam conectados." };
}
