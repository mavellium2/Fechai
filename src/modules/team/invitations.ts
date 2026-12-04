import { createHash, randomBytes } from "node:crypto";
import type { TeamRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { TEAM_ROLE_LABELS } from "@/lib/permissions";

/**
 * Convites para a equipe (SEG-06).
 *
 * O link do e-mail leva o token; no banco fica só o hash (mesmo padrão da
 * redefinição de senha). Vale 72 h e uma vez. Reenviar gera token e prazo novos
 * (o link antigo deixa de valer); cancelar marca `revokedAt`. E-mail que já tem
 * login no fechai não é convidado: 1 login = 1 clínica (ADR-006).
 */

export const INVITE_TTL_HOURS = 72;

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function newToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashInviteToken(token) };
}

export function inviteExpiresAt(from: Date = new Date()): Date {
  return new Date(from.getTime() + INVITE_TTL_HOURS * 60 * 60 * 1000);
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export type InviteProblem = "email_taken" | "already_invited";

export const INVITE_PROBLEM_MESSAGES: Record<InviteProblem, string> = {
  email_taken: "Este e-mail já tem login no fechai. Cada login é de uma clínica só: peça outro e-mail para a pessoa.",
  already_invited: "Já existe um convite em aberto para este e-mail. Reenvie o convite pela lista abaixo.",
};

/** E-mail com login no fechai, em qualquer conta (o e-mail é único no sistema). */
export async function emailHasLogin(email: string): Promise<boolean> {
  const user = await systemScope("convite: e-mail já usado em qualquer conta", () =>
    prisma.user.findUnique({ where: { email }, select: { id: true } }),
  );
  return user !== null;
}

export async function createInvitation(input: {
  tenantId: string;
  email: string;
  teamRole: TeamRole;
  invitedBy: { id: string; label: string };
  /** SEG-07: unidades em que a pessoa vai atuar (vazio = todas). Só as desta conta ficam. */
  unitIds?: string[];
  now?: Date;
}): Promise<{ ok: true; id: string; token: string; expiresAt: Date } | { ok: false; problem: InviteProblem }> {
  const email = normalizeEmail(input.email);
  const now = input.now ?? new Date();
  if (await emailHasLogin(email)) return { ok: false, problem: "email_taken" };
  const open = await prisma.invitation.findFirst({
    where: { tenantId: input.tenantId, email, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
    select: { id: true },
  });
  if (open) return { ok: false, problem: "already_invited" };

  const unitIds = input.unitIds?.length
    ? (await prisma.unit.findMany({ where: { tenantId: input.tenantId, id: { in: input.unitIds }, active: true }, select: { id: true } })).map((unit) => unit.id)
    : [];
  const { token, tokenHash } = newToken();
  const expiresAt = inviteExpiresAt(now);
  const invitation = await prisma.invitation.create({
    data: {
      tenantId: input.tenantId,
      email,
      teamRole: input.teamRole,
      tokenHash,
      expiresAt,
      invitedById: input.invitedBy.id,
      invitedByLabel: input.invitedBy.label.slice(0, 200),
      unitIds,
    },
    select: { id: true },
  });
  return { ok: true, id: invitation.id, token, expiresAt };
}

/** Novo token e novo prazo. O link anterior deixa de valer. */
export async function renewInvitation(tenantId: string, id: string, now = new Date()) {
  const { token, tokenHash } = newToken();
  const expiresAt = inviteExpiresAt(now);
  const updated = await prisma.invitation.updateMany({
    where: { id, tenantId, acceptedAt: null, revokedAt: null },
    data: { tokenHash, expiresAt },
  });
  if (updated.count !== 1) return null;
  const invitation = await prisma.invitation.findFirst({ where: { id, tenantId }, select: { email: true, teamRole: true } });
  return invitation ? { token, expiresAt, ...invitation } : null;
}

export async function revokeInvitation(tenantId: string, id: string, now = new Date()): Promise<boolean> {
  const updated = await prisma.invitation.updateMany({
    where: { id, tenantId, acceptedAt: null, revokedAt: null },
    data: { revokedAt: now },
  });
  return updated.count === 1;
}

/** Convites em aberto (inclusive vencidos, para reenviar). */
export async function listOpenInvitations(tenantId: string) {
  return prisma.invitation.findMany({
    where: { tenantId, acceptedAt: null, revokedAt: null },
    orderBy: { createdAt: "desc" },
    select: { id: true, email: true, teamRole: true, expiresAt: true, createdAt: true, invitedByLabel: true },
  });
}

export type UsableInvitation = {
  id: string;
  tenantId: string;
  tenantName: string;
  email: string;
  teamRole: TeamRole;
  expiresAt: Date;
  unitIds: string[];
};

/**
 * O convite do link, se ainda vale. Sem sessão: a conta sai do próprio token,
 * por isso é de sistema. Vencido, usado, cancelado ou inexistente: `null`, sem
 * dizer qual (como na redefinição de senha).
 */
export async function resolveInvitation(token: string, now = new Date()): Promise<UsableInvitation | null> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const row = await systemScope("convite: conta pelo token", () =>
    prisma.invitation.findUnique({
      where: { tokenHash: hashInviteToken(token) },
      select: {
        id: true, tenantId: true, email: true, teamRole: true, expiresAt: true, acceptedAt: true, revokedAt: true, unitIds: true,
        tenant: { select: { name: true, status: true } },
      },
    }),
  );
  if (!row || row.acceptedAt || row.revokedAt || row.expiresAt <= now) return null;
  if (row.tenant.status !== "active") return null;
  return { id: row.id, tenantId: row.tenantId, tenantName: row.tenant.name, email: row.email, teamRole: row.teamRole, expiresAt: row.expiresAt, unitIds: row.unitIds };
}

/**
 * Aceita o convite: cria o login com o papel do convite e marca o convite como
 * usado, na mesma transação e só se ninguém o usou antes (uso único).
 */
export async function acceptInvitation(input: {
  token: string;
  name: string;
  passwordHash: string;
  now?: Date;
}): Promise<{ ok: true; userId: string; tenantId: string; email: string; teamRole: TeamRole } | { ok: false; problem: "invalid" | "email_taken" }> {
  const now = input.now ?? new Date();
  const invitation = await resolveInvitation(input.token, now);
  if (!invitation) return { ok: false, problem: "invalid" };
  if (await emailHasLogin(invitation.email)) return { ok: false, problem: "email_taken" };

  try {
    return await systemScope("convite: aceite pelo token", () => prisma.$transaction(async (tx) => {
      const claimed = await tx.invitation.updateMany({
        where: { id: invitation.id, tenantId: invitation.tenantId, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
        data: { acceptedAt: now },
      });
      if (claimed.count !== 1) throw new InvitationGone();
      const user = await tx.user.create({
        data: {
          tenantId: invitation.tenantId,
          email: invitation.email,
          name: input.name.trim().slice(0, 120) || null,
          passwordHash: input.passwordHash,
          // Login de cliente na plataforma; o papel na equipe vem do convite.
          role: "OWNER",
          teamRole: invitation.teamRole,
          usesProduct: true,
        },
        select: { id: true },
      });
      await tx.invitation.updateMany({ where: { id: invitation.id, tenantId: invitation.tenantId }, data: { acceptedUserId: user.id } });
      // As unidades do convite que ainda existem nesta conta.
      const units = invitation.unitIds.length
        ? await tx.unit.findMany({ where: { tenantId: invitation.tenantId, id: { in: invitation.unitIds } }, select: { id: true } })
        : [];
      if (units.length) await tx.userUnit.createMany({ data: units.map((unit) => ({ tenantId: invitation.tenantId, userId: user.id, unitId: unit.id })) });
      return { ok: true as const, userId: user.id, tenantId: invitation.tenantId, email: invitation.email, teamRole: invitation.teamRole };
    }));
  } catch (error) {
    if (error instanceof InvitationGone) return { ok: false, problem: "invalid" };
    // Corrida com outro cadastro do mesmo e-mail (índice único).
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") return { ok: false, problem: "email_taken" };
    throw error;
  }
}

class InvitationGone extends Error {}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

export function buildInvitationEmail({ clinicName, invitedBy, teamRole, acceptUrl }: {
  clinicName: string;
  invitedBy: string;
  teamRole: TeamRole;
  acceptUrl: string;
}) {
  const role = TEAM_ROLE_LABELS[teamRole];
  const subject = `Convite para a equipe da ${clinicName} no fechai`;
  const text = [
    "Olá,",
    "",
    `${invitedBy} convidou você para a equipe da ${clinicName} no fechai, como ${role}.`,
    `Abra o link abaixo para criar sua senha e entrar. Ele vale por ${INVITE_TTL_HOURS} horas e só pode ser usado uma vez:`,
    "",
    acceptUrl,
    "",
    "Se você não esperava este convite, ignore este e-mail.",
    "",
    "— fechai",
  ].join("\n");
  const html = `<!doctype html>
<html lang="pt-BR">
  <body style="margin:0;padding:24px;background:#f7f8fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#14171f">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;border:1px solid rgba(20,23,31,0.08)">
      <tr>
        <td style="padding:32px">
          <p style="margin:0 0 24px;font-size:20px;font-weight:700;letter-spacing:-0.01em">fechai<span style="color:#ff6b4a">.</span></p>
          <p style="margin:0 0 16px;font-size:15px;line-height:1.6"><strong>${escapeHtml(invitedBy)}</strong> convidou você para a equipe da <strong>${escapeHtml(clinicName)}</strong> no fechai, como <strong>${role}</strong>.</p>
          <p style="margin:0 0 24px;font-size:15px;line-height:1.6">O link vale por <strong>${INVITE_TTL_HOURS} horas</strong> e só pode ser usado uma vez.</p>
          <p style="margin:0 0 24px"><a href="${escapeHtml(acceptUrl)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#4b3cf0;color:#ffffff;font-weight:600;text-decoration:none">Aceitar o convite</a></p>
          <p style="margin:0;font-size:13px;line-height:1.6;color:#6b7280">Se você não esperava este convite, ignore este e-mail.</p>
        </td>
      </tr>
    </table>
  </body>
</html>`;
  return { subject, text, html };
}
