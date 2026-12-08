import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { hasPermission } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { logProtectedFailure } from "@/lib/protected-log";
import type { Member } from "@/lib/session";
import { tryRecordAudit } from "@/modules/audit/log";
import { CONTACT_ERASURE_REASON_LABELS, type ContactErasureReason } from "./privacy-erasure-reasons";
import { contactPrivacyWhere, readContactPrivacyUnitScope } from "./privacy-scope";

const REQUEST_FIELDS = { protocol: true, requestedAt: true, reason: true } as const;
const UNAVAILABLE = { ok: false, error: "Contato indisponível para registrar este pedido." } as const;
const WRITE_FAILED = { ok: false, error: "Não foi possível registrar o pedido. Tente novamente." } as const;
const MAX_ATTEMPTS = 3;

type Result = { ok: true; protocol: string } | { ok: false; error: string };
type ScopedReader = Pick<Prisma.TransactionClient, "user" | "userUnit" | "unit">;

function canRequest(member: Pick<Member, "teamRole" | "extraPermissions">) {
  return hasPermission(member, "conversas:ver") && hasPermission(member, "pacientes:lgpd");
}

function ownMember(tenantId: string, member: Member, leadId: string) {
  return Boolean(tenantId && leadId && member?.userId && member.tenantId === tenantId
    && member.actorUserId === member.userId && !member.impersonating && canRequest(member));
}

async function contactForMember(db: ScopedReader, tenantId: string, member: Member, leadId: string) {
  const current = await db.user.findFirst({
    where: { id: member.userId, tenantId, role: "OWNER", active: true },
    select: { teamRole: true, extraPermissions: true },
  });
  if (!current || !canRequest(current)) return null;
  const units = await readContactPrivacyUnitScope(tenantId, { userId: member.userId, teamRole: current.teamRole }, db);
  return { contact: contactPrivacyWhere(tenantId, leadId, units).contact, teamRole: current.teamRole };
}

export async function loadContactErasureRequest(tenantId: string, member: Member, leadId: string) {
  if (!ownMember(tenantId, member, leadId)) return null;
  const scope = await contactForMember(prisma, tenantId, member, leadId);
  if (!scope) return null;
  const visible = await prisma.lead.findFirst({
    where: scope.contact,
    select: { erasureRequest: { select: REQUEST_FIELDS } },
  });
  return visible?.erasureRequest ?? null;
}

export async function requestContactErasure(
  tenantId: string,
  member: Member,
  leadId: string,
  input: { reason: unknown; confirmed: unknown },
): Promise<Result> {
  if (!ownMember(tenantId, member, leadId)) return UNAVAILABLE;
  if (input.confirmed !== true) return { ok: false, error: "Confirme o registro do pedido para continuar." };
  if (typeof input.reason !== "string" || !Object.hasOwn(CONTACT_ERASURE_REASON_LABELS, input.reason)) {
    return { ok: false, error: "Selecione a origem do pedido." };
  }
  const reason = input.reason as ContactErasureReason;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const scope = await contactForMember(tx, tenantId, member, leadId);
        if (!scope) return UNAVAILABLE;
        const visible = await tx.lead.findFirst({
          where: scope.contact,
          select: { id: true, erasureRequest: { select: { protocol: true } } },
        });
        if (!visible) return UNAVAILABLE;
        if (visible.erasureRequest) return { ok: true, protocol: visible.erasureRequest.protocol };

        const protocol = randomUUID();
        const inserted = await tx.contactErasureRequest.createMany({
          data: { tenantId, leadId: visible.id, protocol, reason },
          skipDuplicates: true,
        });
        if (inserted.count === 0) {
          const existing = await tx.contactErasureRequest.findFirst({
            where: { tenantId, leadId: visible.id },
            select: { protocol: true },
          });
          return existing ? { ok: true, protocol: existing.protocol } : WRITE_FAILED;
        }

        const recorded = await tryRecordAudit({
          event: "privacy.contact_erasure_requested",
          tenantId,
          actor: { id: member.userId, role: scope.teamRole },
          target: { type: "ContactErasureRequest", id: protocol },
          meta: { reason },
        }, tx);
        if (!recorded) throw new Error("A auditoria é necessária para registrar o pedido.");
        return { ok: true, protocol };
      }, { isolationLevel: "Serializable" });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034" && attempt < MAX_ATTEMPTS) continue;
      logProtectedFailure("[contatos] não foi possível registrar o pedido de eliminação");
      return WRITE_FAILED;
    }
  }
  return WRITE_FAILED;
}
