import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { clearSupportAccess, getSupportAccess, setSupportAccess, SUPPORT_ACCESS_TTL_MS } from "@/lib/impersonation";
import { prisma } from "@/lib/prisma";
import { logProtectedFailure } from "@/lib/protected-log";
import { systemScope } from "@/lib/tenant-scope";
import { tryRecordAudit } from "@/modules/audit/log";
import { notifySupportOwner, PANEL_TICKET } from "@/modules/audit/support-notice";

/** Motivo registrado na abertura com um clique. */
const PANEL_REASON = "Acesso aberto pelo painel administrativo.";

const userIdSchema = z.string().regex(/^[a-z0-9_-]{1,100}$/i);
const detailSchema = z.object({
  reason: z.string().trim().transform((value) => value.replace(/\s+/g, " "))
    .pipe(z.string().min(12).max(300)),
  ticket: z.string().trim().regex(/^[a-z0-9][a-z0-9._-]{0,59}$/i),
});

type Actor = { id: string; email: string | null };
type AuditReader = Pick<Prisma.TransactionClient, "auditLog">;
type StartResult = { ok: true } | { ok: false; error: string };

/** Chamado pela ação que confere a sessão real de superadmin. */
export async function beginSupportAccess(actor: Actor & { tenantId: string }, targetUserId: unknown): Promise<StartResult> {
  const parsed = userIdSchema.safeParse(targetUserId);
  if (!parsed.success) return { ok: false, error: "Selecione um usuário ativo de uma conta ativa." };
  // Abrir outro painel encerra o anterior e registra a saída.
  if (await getSupportAccess(actor.id) && !(await endSupportAccess(actor))) {
    return { ok: false, error: "Não foi possível sair do painel anterior. Tente de novo." };
  }

  const userId = parsed.data;
  const ticket = PANEL_TICKET;
  const reason = PANEL_REASON;
  const target = await systemScope("suporte: localizar cliente pelo login escolhido no painel administrativo", () =>
    prisma.user.findFirst({
      where: {
        id: userId, tenantId: { not: actor.tenantId }, role: "OWNER", active: true,
        tenant: { status: "active", users: { none: { role: "SUPERADMIN" } } },
      },
      select: { tenantId: true },
    }),
  );
  if (!target?.tenantId) return { ok: false, error: "Selecione um usuário ativo de uma conta ativa." };

  const tenantId = target.tenantId;
  const accessId = randomUUID();
  const startedAt = new Date();
  const expiresAt = new Date(+startedAt + SUPPORT_ACCESS_TTL_MS);
  const auditTarget = { type: "SupportAccess", id: accessId };
  const auditActor = { id: actor.id, email: actor.email, role: "SUPERADMIN" };

  const started = await tryRecordAudit({
    event: "admin.support_access_started", tenantId, actor: auditActor, target: auditTarget,
    meta: { accessId, ticket, reason, expiresAt: expiresAt.toISOString() },
  });
  if (!started) return { ok: false, error: "Não foi possível registrar o acesso na auditoria." };

  try {
    await setSupportAccess({ actorId: actor.id, tenantId, accessId, expiresAt });
  } catch {
    logProtectedFailure("[suporte] não foi possível abrir o painel do cliente");
    await tryRecordAudit({ event: "admin.support_access_ended", tenantId, actor: auditActor, target: auditTarget });
    return { ok: false, error: "Não foi possível abrir o painel do cliente." };
  }

  const notified = await notifySupportOwner({ tenantId, reason, ticket, startedAt }).catch(() => false);
  if (!notified) {
    await tryRecordAudit({ event: "admin.support_notice_failed", tenantId, actor: auditActor, target: auditTarget });
  }
  return { ok: true };
}

export async function currentSupportAccess(actorId: string, db: AuditReader = prisma) {
  const access = await getSupportAccess(actorId);
  if (!access) return null;

  const records = await db.auditLog.findMany({
    where: {
      tenantId: access.tenantId, actorId, targetType: "SupportAccess", targetId: access.accessId,
      event: { in: ["admin.support_access_started", "admin.support_access_ended"] },
      tenant: { status: "active", users: { none: { role: "SUPERADMIN" } } },
    },
    select: { event: true, meta: true }, take: 2,
  });
  if (records.length !== 1 || records[0].event !== "admin.support_access_started") return null;
  const meta = records[0].meta;
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
  const detail = detailSchema.safeParse(meta);
  if (!detail.success) return null;
  return { ...access, ...detail.data };
}

export async function endSupportAccess(actor: Actor, { signingOut = false } = {}) {
  const access = await getSupportAccess(actor.id);
  const ended = !access || await tryRecordAudit({
    event: "admin.support_access_ended", tenantId: access.tenantId,
    actor: { ...actor, role: "SUPERADMIN" }, target: { type: "SupportAccess", id: access.accessId },
  });
  if (ended || signingOut) await clearSupportAccess();
  return ended;
}
