import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { logProtectedFailure } from "@/lib/protected-log";
import { tryRecordAudit } from "@/modules/audit/log";
import { currentSupportAccess } from "./support-access";

type SupportActor = { id: string; email: string | null };
type Access = NonNullable<Awaited<ReturnType<typeof currentSupportAccess>>>;
type WriteResult = { ok: true; info: string } | { ok: false; error: string };

const reasonSchema = z.string().trim().transform((reason) => reason.replace(/\s+/g, " ")).pipe(z.string().min(12).max(300));
const nameSchema = z.string().trim().min(2).max(120)
  .refine((name) => Array.from(name).every((character) => character >= " " && character !== "\u007f"));
const ENDED = "Abra uma sessão de suporte válida.";
const READ_ONLY = "Libere a edição com uma segunda justificativa para alterar o nome.";

export async function supportWriteGrant(access: Access, db: Pick<Prisma.TransactionClient, "auditLog"> = prisma) {
  const grant = await db.auditLog.findFirst({
    where: {
      tenantId: access.tenantId, actorId: access.actorId, targetType: "SupportAccess", targetId: access.accessId,
      event: "admin.support_write_enabled",
    },
    select: { meta: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  const meta = grant?.meta;
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
  const reason = reasonSchema.safeParse(meta.reason);
  return reason.success && +access.expiresAt > Date.now() ? reason.data : null;
}

export async function enableSupportWrite(actor: SupportActor, rawReason: unknown): Promise<WriteResult> {
  const parsed = reasonSchema.safeParse(rawReason);
  if (!parsed.success) return { ok: false, error: "Informe uma justificativa de 12 a 300 caracteres." };
  try {
    return await prisma.$transaction(async (tx) => {
      const access = await currentSupportAccess(actor.id, tx);
      if (!access) return { ok: false, error: ENDED };
      if (await supportWriteGrant(access, tx)) return { ok: true, info: "A edição já está liberada nesta sessão." };
      const audited = await tryRecordAudit({
        event: "admin.support_write_enabled", tenantId: access.tenantId,
        actor: { ...actor, role: "SUPERADMIN" }, target: { type: "SupportAccess", id: access.accessId },
        meta: { reason: parsed.data, ticket: access.ticket, expiresAt: access.expiresAt.toISOString() },
      }, tx);
      if (!audited) throw new Error("Auditoria indisponível");
      return { ok: true, info: "Edição liberada nesta sessão." };
    }, { isolationLevel: "Serializable" });
  } catch {
    logProtectedFailure("[suporte] não foi possível liberar edição");
    return { ok: false, error: "Não foi possível liberar a edição. Tente novamente." };
  }
}

export async function updateSupportClinicName(actor: SupportActor, rawName: unknown): Promise<WriteResult> {
  const parsed = nameSchema.safeParse(rawName);
  if (!parsed.success) return { ok: false, error: "Informe um nome de 2 a 120 caracteres." };
  try {
    return await prisma.$transaction(async (tx) => {
      const access = await currentSupportAccess(actor.id, tx);
      if (!access) return { ok: false, error: ENDED };
      const reason = await supportWriteGrant(access, tx);
      if (!reason) return { ok: false, error: READ_ONLY };

      const { tenantId, accessId, ticket } = access;
      const where = { id: tenantId, status: "active", users: { none: { role: "SUPERADMIN" as const } } };
      const clinic = await tx.tenant.findFirst({ where, select: { name: true } });
      if (!clinic || +access.expiresAt <= Date.now()) return { ok: false, error: ENDED };
      const name = parsed.data;
      if (clinic.name === name) return { ok: true, info: "O nome já está atualizado." };
      const updated = await tx.tenant.updateMany({ where: { ...where, name: clinic.name }, data: { name } });
      if (updated.count !== 1) return { ok: false, error: "A conta mudou. Atualize a página e tente novamente." };
      const audited = await tryRecordAudit({
        event: "admin.support_clinic_name_updated", tenantId,
        actor: { ...actor, role: "SUPERADMIN" }, target: { type: "Tenant", id: tenantId },
        before: { name: clinic.name }, after: { name }, meta: { accessId, ticket, reason },
      }, tx);
      if (!audited) throw new Error("Auditoria indisponível");
      return { ok: true, info: "Nome da clínica atualizado." };
    }, { isolationLevel: "Serializable" });
  } catch {
    logProtectedFailure("[suporte] não foi possível atualizar o nome da clínica");
    return { ok: false, error: "Não foi possível atualizar o nome. Tente novamente." };
  }
}
