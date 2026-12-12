import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { hasPermission } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { logProtectedFailure } from "@/lib/protected-log";
import type { Member } from "@/lib/session";
import { tryRecordAudit } from "@/modules/audit/log";
import {
  CONTACT_ERASURE_REASON_LABELS,
  CONTACT_ERASURE_RETURN_REASON_LABELS,
  type ContactErasureReason,
  type ContactErasureReturnReason,
} from "./privacy-erasure-reasons";
import { contactPrivacyWhere, readContactPrivacyUnitScope } from "./privacy-scope";

const REVIEW_FIELDS = { status: true, revision: true, reviewedAt: true, reviewReference: true, returnReason: true } as const;
const REQUEST_FIELDS = { protocol: true, requestedAt: true, reason: true, ...REVIEW_FIELDS } as const;
const UNAVAILABLE = { ok: false, error: "Contato indisponível para registrar este pedido." } as const;
const WRITE_FAILED = { ok: false, error: "Não foi possível registrar o pedido. Tente novamente." } as const;
const MAX_ATTEMPTS = 3;
const REVIEW_UNAVAILABLE = { ok: false, error: "Solicitação indisponível para revisão." } as const;
const REVIEW_CONFLICT = { ok: false, error: "A decisão mudou. Atualize a ficha antes de revisar novamente." } as const;
const REVIEW_FAILED = { ok: false, error: "Não foi possível salvar a decisão. Tente novamente." } as const;
const REVIEW_SAVED = { ok: true } as const;

type Result = { ok: true; protocol: string } | { ok: false; error: string };
type ReviewResult = typeof REVIEW_SAVED | { ok: false; error: string };
type ReviewInput = {
  protocol: unknown;
  revision: unknown;
  decision: unknown;
  returnReason: unknown;
  reference: unknown;
  confirmed: unknown;
};
type ScopedReader = Pick<Prisma.TransactionClient, "user" | "userUnit" | "unit">;

function canRequest(member: Pick<Member, "teamRole" | "extraPermissions">) {
  return hasPermission(member, "conversas:ver") && hasPermission(member, "pacientes:lgpd");
}

export function canManageErasure(tenantId: string, member: Member) {
  return Boolean(tenantId && member?.userId && member.tenantId === tenantId
    && member.actorUserId === member.userId && !member.impersonating && canRequest(member));
}

function ownMember(tenantId: string, member: Member, leadId: string) {
  return Boolean(leadId && canManageErasure(tenantId, member));
}

function isReviewer(role: Member["teamRole"]) {
  return role === "OWNER" || role === "ADMIN";
}

async function currentMember(db: ScopedReader, tenantId: string, member: Member) {
  const current = await db.user.findFirst({
    where: { id: member.userId, tenantId, role: "OWNER", active: true, tenant: { status: "active" } },
    select: { teamRole: true, extraPermissions: true },
  });
  return current && canRequest(current) ? current : null;
}

export async function erasureReviewer(db: ScopedReader, tenantId: string, member: Member) {
  if (!canManageErasure(tenantId, member) || !isReviewer(member.teamRole)) return null;
  const current = await currentMember(db, tenantId, member);
  return current && isReviewer(current.teamRole) ? { id: member.userId, role: current.teamRole } : null;
}

async function contactForMember(db: ScopedReader, tenantId: string, member: Member, leadId: string) {
  const current = await currentMember(db, tenantId, member);
  if (!current) return null;
  const units = await readContactPrivacyUnitScope(tenantId, { userId: member.userId, teamRole: current.teamRole }, db);
  return { contact: contactPrivacyWhere(tenantId, leadId, units).contact, teamRole: current.teamRole };
}

export async function loadContactErasureRequest(tenantId: string, member: Member, leadId: string) {
  if (!ownMember(tenantId, member, leadId)) return null;
  const scope = await contactForMember(prisma, tenantId, member, leadId);
  if (!scope) return null;
  const visible = await prisma.lead.findFirst({
    where: scope.contact,
    select: { erasureRequest: { select: { ...REQUEST_FIELDS, reviewReference: isReviewer(scope.teamRole) } } },
  });
  return visible?.erasureRequest ? { ...visible.erasureRequest, reviewReference: visible.erasureRequest.reviewReference ?? null } : null;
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

export async function reviewContactErasure(
  tenantId: string,
  member: Member,
  leadId: string,
  input: ReviewInput,
): Promise<ReviewResult> {
  if (!ownMember(tenantId, member, leadId) || !isReviewer(member.teamRole)) return REVIEW_UNAVAILABLE;
  const { protocol, revision, decision, returnReason } = input;
  if (typeof protocol !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(protocol)
    || typeof revision !== "number" || !Number.isInteger(revision) || revision < 0 || revision >= 2_147_483_647
    || input.confirmed !== true) {
    return { ok: false, error: "Confirme a decisão no protocolo atual." };
  }

  const reference = typeof input.reference === "string" && input.reference.length <= 64 ? input.reference.trim().toUpperCase() : "";
  const approving = decision === "APPROVE";
  if (approving) {
    if (!/^[A-Z]{2,16}-[0-9]{1,10}$/.test(reference)) {
      return { ok: false, error: "Informe a referência interna da aprovação, no formato PRIV-123." };
    }
  } else if (decision !== "RETURN_FOR_REVIEW" || typeof returnReason !== "string"
    || !Object.hasOwn(CONTACT_ERASURE_RETURN_REASON_LABELS, returnReason)) {
    return { ok: false, error: "Selecione o motivo da devolução." };
  }
  const update = {
    status: approving ? "APPROVED" : "CHANGES_REQUESTED",
    reviewReference: approving ? reference : null,
    returnReason: approving ? null : returnReason as ContactErasureReturnReason,
  } as const;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const scope = await contactForMember(tx, tenantId, member, leadId);
        if (!scope || !isReviewer(scope.teamRole)) return REVIEW_UNAVAILABLE;

        const visible = await tx.lead.findFirst({
          where: scope.contact,
          select: { erasureRequest: { select: { protocol: true, ...REVIEW_FIELDS } } },
        });
        const current = visible?.erasureRequest;
        if (!current || current.protocol !== protocol) return REVIEW_UNAVAILABLE;

        const sameDecision = current.status === update.status && current.reviewReference === update.reviewReference
          && current.returnReason === update.returnReason;
        if (sameDecision && (current.revision === revision || current.revision === revision + 1)) return REVIEW_SAVED;
        if (current.revision !== revision || (approving && current.status === "APPROVED")
          || (update.returnReason === "REVOKED" && current.status !== "APPROVED")) return REVIEW_CONFLICT;

        const reviewed = await tx.contactErasureRequest.updateMany({
          where: { tenantId, leadId, protocol, revision, status: current.status },
          data: { ...update, revision: { increment: 1 }, reviewedAt: new Date() },
        });
        if (!reviewed.count) return REVIEW_CONFLICT;

        const recorded = await tryRecordAudit({
          event: "privacy.contact_erasure_reviewed",
          tenantId,
          actor: { id: member.userId, role: scope.teamRole },
          target: { type: "ContactErasureRequest", id: protocol },
          meta: { fromStatus: current.status, status: update.status, reason: update.returnReason, revision: revision + 1 },
        }, tx);
        if (!recorded) throw new Error("A auditoria é necessária para salvar a revisão.");
        return REVIEW_SAVED;
      }, { isolationLevel: "Serializable" });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034" && attempt < MAX_ATTEMPTS) continue;
      logProtectedFailure("[contatos] não foi possível salvar a revisão de eliminação");
      return REVIEW_FAILED;
    }
  }
  return REVIEW_FAILED;
}
