import { createHash, randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logProtectedFailure } from "@/lib/protected-log";
import { tryRecordAudit, type RecordAuditInput } from "@/modules/audit/log";
import { currentSupportAccess } from "./support-access";

export type SupportConversationScope = {
  tenantId: string;
  accessId: string;
  actorId: string;
  ticket: string;
  reason: string;
};
export type SupportIdentity = { id: string; email: string | null };
export type SupportOwner = SupportIdentity & { tenantId: string };

type Failure = { ok: false; error: string };
type Result = { ok: true } | Failure;
type RequestResult = { ok: true; created: boolean } | Failure;
type Decision = "APPROVED" | "DENIED" | "REVOKED";

const REQUEST_DURATION_MS = 24 * 60 * 60_000;
const SAVED = { ok: true } as const;

function failure(error: string): Failure {
  return { ok: false, error };
}

function clinic(tenantId: string): Prisma.TenantWhereInput {
  return { id: tenantId, status: "active", users: { none: { role: "SUPERADMIN" } } };
}

function ownedClinic(owner: SupportOwner): Prisma.TenantWhereInput {
  return {
    ...clinic(owner.tenantId),
    users: {
      none: { role: "SUPERADMIN" },
      some: { id: owner.id, tenantId: owner.tenantId, role: "OWNER", teamRole: "OWNER", active: true },
    },
  };
}

function scopeKey({ tenantId, actorId, ticket }: SupportConversationScope): string {
  return createHash("sha256").update(JSON.stringify([tenantId, actorId, ticket.toLowerCase()])).digest("hex");
}

function scopedRequest(scope: SupportConversationScope, now: Date): Prisma.SupportConversationRequestWhereInput {
  return { tenantId: scope.tenantId, scopeKey: scopeKey(scope), actorId: scope.actorId, expiresAt: { gt: now } };
}

/** Recebe somente um escopo de suporte autenticado e conferido na requisição. */
export async function getSupportConversationAccess(scope: SupportConversationScope) {
  const tenant = await prisma.tenant.findFirst({
    where: clinic(scope.tenantId),
    select: {
      supportConversationApprovalRequired: true,
      supportConversationRequests: {
        where: scopedRequest(scope, new Date()),
        select: { id: true, status: true, expiresAt: true },
        take: 1,
      },
    },
  });
  return {
    required: tenant?.supportConversationApprovalRequired ?? true,
    request: tenant?.supportConversationRequests[0] ?? null,
  };
}

/** Confere a política e a validade do pedido na mesma consulta, inclusive para áudio. */
export async function hasSupportConversationAccess(scope: SupportConversationScope): Promise<boolean> {
  const tenant = await prisma.tenant.findFirst({
    where: {
      ...clinic(scope.tenantId),
      OR: [
        { supportConversationApprovalRequired: false },
        { supportConversationRequests: { some: { ...scopedRequest(scope, new Date()), status: "APPROVED" } } },
      ],
    },
    select: { id: true },
  });
  return Boolean(tenant);
}

export async function getSupportConversationSettings(tenantId: string) {
  const tenant = await prisma.tenant.findFirst({
    where: clinic(tenantId),
    select: {
      supportConversationApprovalRequired: true,
      supportConversationRequests: {
        where: { tenantId, expiresAt: { gt: new Date() } },
        orderBy: { requestedAt: "desc" },
        select: { id: true, ticket: true, reason: true, status: true, requestedAt: true, expiresAt: true },
      },
    },
  });
  return {
    required: tenant?.supportConversationApprovalRequired ?? true,
    requests: tenant?.supportConversationRequests ?? [],
  };
}

export async function hasPendingSupportConversationRequest(tenantId: string): Promise<boolean> {
  const request = await prisma.supportConversationRequest.findFirst({
    where: {
      tenantId, status: "PENDING", expiresAt: { gt: new Date() },
      tenant: { ...clinic(tenantId), supportConversationApprovalRequired: true },
    },
    select: { id: true },
  });
  return Boolean(request);
}

async function requireAudit(db: Prisma.TransactionClient, input: RecordAuditInput): Promise<void> {
  if (!(await tryRecordAudit(input, db))) throw new Error("Não foi possível gravar a autorização na auditoria.");
}

async function change<T>(operation: (db: Prisma.TransactionClient) => Promise<T>): Promise<T | Failure> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await prisma.$transaction(operation, { isolationLevel: "Serializable" });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034" && attempt < 2) continue;
      logProtectedFailure("[suporte] não foi possível registrar a autorização de conversas");
      return failure("Não foi possível registrar esta alteração. Tente de novo.");
    }
  }
  return failure("Não foi possível registrar esta alteração. Tente de novo.");
}

export async function requestSupportConversationAccess(actor: SupportIdentity, scope: SupportConversationScope): Promise<RequestResult> {
  if (actor.id !== scope.actorId) return failure("O acesso de suporte não está disponível.");

  return change(async (db): Promise<RequestResult> => {
    const access = await currentSupportAccess(actor.id, db);
    if (!access || access.accessId !== scope.accessId || access.tenantId !== scope.tenantId) {
      return failure("Abra uma sessão de suporte válida.");
    }
    const { tenantId, actorId, ticket, reason, accessId } = access;
    const tenant = await db.tenant.findFirst({
      where: { ...clinic(tenantId), supportConversationApprovalRequired: true },
      select: { id: true },
    });
    if (!tenant) return failure("A clínica não está recebendo pedidos de aprovação agora.");

    const requestedAt = new Date();
    const key = scopeKey(access);
    const previous = await db.supportConversationRequest.findFirst({
      where: { tenantId, scopeKey: key },
      select: { expiresAt: true },
    });
    if (previous && previous.expiresAt > requestedAt) return { ok: true, created: false };

    const id = randomUUID();
    const expiresAt = new Date(+requestedAt + REQUEST_DURATION_MS);
    const request = { id, tenantId, scopeKey: key, actorId, ticket, reason, requestedAt, expiresAt, status: "PENDING" as const };
    const changed = previous
      ? await db.supportConversationRequest.updateMany({
        where: { tenantId, scopeKey: key, expiresAt: { lte: requestedAt } },
        data: request,
      })
      : await db.supportConversationRequest.createMany({ data: request, skipDuplicates: true });
    if (changed.count !== 1) return { ok: true, created: false };

    await requireAudit(db, {
      event: "admin.support_conversations_requested", tenantId,
      actor: { ...actor, role: "SUPERADMIN" }, target: { type: "SupportConversationRequest", id },
      meta: { accessId, ticket, reason, expiresAt: expiresAt.toISOString() },
    });
    return { ok: true, created: true };
  });
}

const DECISIONS = {
  APPROVED: { from: "PENDING", event: "admin.support_conversations_approved" },
  DENIED: { from: "PENDING", event: "admin.support_conversations_denied" },
  REVOKED: { from: "APPROVED", event: "admin.support_conversations_revoked" },
} as const;

export async function decideSupportConversationAccess(owner: SupportOwner, requestId: string, decision: Decision): Promise<Result> {
  if (!Object.hasOwn(DECISIONS, decision) || !/^[0-9a-f-]{36}$/i.test(requestId)) return failure("Pedido inválido.");
  const { from, event } = DECISIONS[decision];
  return change(async (db): Promise<Result> => {
    const now = new Date();
    const { tenantId } = owner;
    const where = {
      tenantId, id: requestId, status: from, expiresAt: { gt: now },
      tenant: { ...ownedClinic(owner), supportConversationApprovalRequired: true },
    };
    const request = await db.supportConversationRequest.findFirst({
      where, select: { scopeKey: true, ticket: true, expiresAt: true },
    });
    if (!request) return failure("Este pedido não está disponível para esta decisão.");

    const changed = await db.supportConversationRequest.updateMany({
      where: { ...where, scopeKey: request.scopeKey },
      data: { status: decision },
    });
    if (changed.count !== 1) return failure("A situação do pedido mudou. Atualize a página.");

    await requireAudit(db, {
      event, tenantId,
      actor: { id: owner.id, email: owner.email, role: "OWNER" }, target: { type: "SupportConversationRequest", id: requestId },
      meta: { ticket: request.ticket, expiresAt: request.expiresAt.toISOString() },
    });
    return SAVED;
  });
}

export async function setSupportConversationPolicy(owner: SupportOwner, required: boolean): Promise<Result> {
  return change(async (db): Promise<Result> => {
    const { tenantId } = owner;
    const where = ownedClinic(owner);
    const tenant = await db.tenant.findFirst({ where, select: { supportConversationApprovalRequired: true } });
    if (!tenant) return failure("Apenas um Dono ativo pode definir esta regra.");
    if (tenant.supportConversationApprovalRequired === required) return SAVED;

    const updated = await db.tenant.updateMany({
      where: { ...where, supportConversationApprovalRequired: !required },
      data: { supportConversationApprovalRequired: required },
    });
    if (updated.count !== 1) return failure("A configuração mudou. Atualize a página.");

    const now = new Date();
    const ended = required ? await db.supportConversationRequest.updateMany({
      where: { tenantId, expiresAt: { gt: now }, status: { in: ["PENDING", "APPROVED"] } },
      data: { expiresAt: now, status: "REVOKED" },
    }) : { count: 0 };
    await requireAudit(db, {
      event: "admin.support_conversations_policy_changed", tenantId,
      actor: { id: owner.id, email: owner.email, role: "OWNER" }, target: { type: "Tenant", id: tenantId },
      before: { supportConversationApprovalRequired: !required },
      after: { supportConversationApprovalRequired: required },
      meta: { endedRequests: ended.count },
    });
    return SAVED;
  });
}
