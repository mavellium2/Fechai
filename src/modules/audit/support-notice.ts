import { dateLabel, timeLabel } from "@/lib/format";
import { isMailConfigured, sendMail } from "@/lib/mail";
import { prisma } from "@/lib/prisma";
import { logProtectedFailure } from "@/lib/protected-log";
import type { Member } from "@/lib/session";
import { listTeamMembers } from "@/modules/team/members";

export const SUPPORT_HISTORY_PATH = "/configuracoes/historico?evento=admin.support_access_started";

/**
 * Acesso aberto com um clique, sem número de chamado. É fixo para a aprovação do
 * Dono valer pelas 24 horas dela, mesmo que o suporte saia e entre de novo.
 */
export const PANEL_TICKET = "painel";

type SupportNoticeInput = {
  tenantId: string;
  reason: string;
  ticket: string;
  startedAt: Date;
};

function escapeHtml(value: string) {
  const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return value.replace(/[&<>"']/g, (character) => entities[character]);
}

function historyUrl() {
  const configured = (process.env.AUTH_URL ?? process.env.NEXTAUTH_URL)?.trim();
  if (!configured) return null;
  try {
    const origin = new URL(configured);
    if (!["https:", "http:"].includes(origin.protocol) || origin.username || origin.password) return null;
    return new URL(SUPPORT_HISTORY_PATH, origin).href;
  } catch {
    return null;
  }
}

/** Confirma o aceite pelo provedor para cada Dono ativo da equipe. */
export async function notifySupportOwner({ tenantId, reason, ticket, startedAt }: SupportNoticeInput): Promise<boolean> {
  if (!isMailConfigured()) return false;
  try {
    const owners = await listTeamMembers(tenantId, { teamRoles: ["OWNER"] });
    if (!owners.length) return false;
    const when = `${dateLabel(startedAt)} às ${timeLabel(startedAt)} (Brasília)`;
    const url = historyUrl();
    const instruction = "Consulte Configurações → Histórico na sua conta.";
    const text = [
      `Suporte Mavellium abriu o painel da sua conta em ${when}.`,
      `Motivo: ${reason}`,
      ...(ticket === PANEL_TICKET ? [] : [`Chamado: ${ticket}`]),
      "",
      url ?? instruction,
    ].join("\n");
    const history = url ? `<a href="${escapeHtml(url)}">Abrir o histórico da clínica</a>` : escapeHtml(instruction);
    const html = [
      `<p>Suporte Mavellium abriu o painel da sua conta em ${escapeHtml(when)}.</p>`,
      `<p><strong>Motivo</strong> ${escapeHtml(reason)}${ticket === PANEL_TICKET ? "" : `<br><strong>Chamado</strong> ${escapeHtml(ticket)}`}</p>`,
      `<p>${history}</p>`,
    ].join("");
    const results = await Promise.allSettled(owners.map(({ email }) => sendMail({
      to: email,
      subject: "Aviso de acesso do Suporte Mavellium no Fechai",
      html,
      text,
      sensitive: true,
    })));
    if (results.every((result) => result.status === "fulfilled" && result.value.ok)) return true;
  } catch {
    // O aviso no painel continua disponível pela trilha.
  }
  logProtectedFailure("[suporte] não foi possível completar a notificação por e-mail");
  return false;
}

export async function latestSupportNotice(member: Member) {
  if (!member.tenantId || member.teamRole !== "OWNER" || member.impersonating || member.actorUserId !== member.userId) return null;
  try {
    const event = await prisma.auditLog.findFirst({
      where: {
        tenantId: member.tenantId,
        tenant: { status: "active" },
        event: "admin.support_access_started",
        targetType: "SupportAccess",
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { createdAt: true, meta: true },
    });
    const meta = event?.meta;
    if (!event || !meta || typeof meta !== "object" || Array.isArray(meta)) return null;
    const { reason, ticket } = meta;
    if (typeof reason !== "string" || !reason.trim() || reason.length > 300
      || typeof ticket !== "string" || !/^[a-z0-9][a-z0-9._-]{0,59}$/i.test(ticket)) return null;
    return { createdAt: event.createdAt, reason, ticket };
  } catch {
    logProtectedFailure("[suporte] não foi possível consultar o último acesso");
    return null;
  }
}
