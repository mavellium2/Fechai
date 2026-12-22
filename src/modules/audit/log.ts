import type { Prisma } from "@prisma/client";
import { auth } from "@/auth";
import { getSupportAccess } from "@/lib/impersonation";
import { prisma } from "@/lib/prisma";
import { logProtectedFailure } from "@/lib/protected-log";
import { requestContext } from "@/lib/request-context";
import { notifyAuditFailure } from "./alert";
import { diffFields, hasChanges } from "./diff";
import { AUDIT_EVENTS, eventDef, type AuditEvent } from "./events";
import { redactSnapshot } from "./redact";

/**
 * Escrita da trilha de auditoria.
 *
 * Duas regras que valem para tudo aqui:
 *
 * 1. **Nunca lança.** Em geral, a gravação é observação. Para operações
 *    de autorização sensíveis, o chamador verifica o resultado e pode
 *    cancelar a transação quando a gravação falha.
 * 2. **O chamador não monta o ator.** Quem fez, em qual conta e de qual IP sai
 *    da sessão e dos headers aqui dentro. Passar isso por parâmetro faria cada
 *    action repetir cinco linhas — e a primeira que esquecesse gravaria um log
 *    anônimo, que é pior que nenhum log.
 */

type Target = {
  /** Modelo do Prisma: "Agent", "Tenant", "Lead"… */
  type: string;
  id: string;
  /** Nome legível no momento do evento. */
  label?: string | null;
};

export type RecordAuditInput = {
  event: AuditEvent;
  target?: Target;
  before?: unknown;
  after?: unknown;
  meta?: Record<string, unknown>;
  /**
   * Sobrepõe o tenant resolvido pela sessão. Usado em dois casos: quando o
   * admin age sobre a conta de OUTRA pessoa (o tenant do log é o alvo, não o
   * do admin) e quando não há sessão (webhook, worker).
   */
  tenantId?: string | null;
  /** Ator explícito em rotinas de sistema ou para gravar só a identidade já autorizada. */
  actor?: { id?: string | null; email?: string | null; role?: string } | null;
};

/**
 * Grava um evento. Uma falha aciona o alerta e preserva o contrato de retorno.
 */
export async function recordAudit(input: RecordAuditInput): Promise<void> {
  await tryRecordAudit(input);
}

type AuditWriter = Pick<Prisma.TransactionClient, "auditLog" | "tenant">;

/** Permite que operações sensíveis exijam a gravação da trilha antes de continuar. */
export async function tryRecordAudit(input: RecordAuditInput, db: AuditWriter = prisma): Promise<boolean> {
  try {
    const def = eventDef(input.event);
    if (!def) {
      logProtectedFailure("[audit] evento desconhecido");
      await notifyAuditFailure("write");
      return false;
    }

    const actor = await resolveActor(input.actor);
    const tenantId = input.tenantId !== undefined ? input.tenantId : actor.tenantId;
    const tenantName = tenantId ? await tenantNameOf(tenantId, db) : null;
    const context = await safeRequestContext();

    await db.auditLog.create({
      data: {
        tenantId: tenantId ?? null,
        tenantName,
        actorId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        impersonated: actor.impersonated ?? false,
        event: input.event,
        kind: def.kind,
        targetType: input.target?.type ?? null,
        targetId: input.target?.id ?? null,
        targetLabel: input.target?.label ?? null,
        before: toJson(input.before),
        after: toJson(input.after),
        meta: toJson(input.meta),
        ip: context?.ip ?? null,
        userAgent: context?.userAgent ?? null,
        revertible: def.revertible === true,
      },
    });
    return true;
  } catch {
    logProtectedFailure("[audit] não foi possível registrar o evento");
    await notifyAuditFailure("write");
    return false;
  }
}

export type RecordChangeInput = {
  event: AuditEvent;
  target: Target;
  /** Estado antes — normalmente o registro lido no começo da action. */
  before: Record<string, unknown> | null | undefined;
  /** Estado depois. Só as chaves aqui presentes entram na comparação. */
  after: Record<string, unknown> | null | undefined;
  meta?: Record<string, unknown>;
  tenantId?: string | null;
  actor?: RecordAuditInput["actor"];
};

/**
 * Grava uma ALTERAÇÃO, com o diff já calculado — e **não grava nada se nada
 * mudou**. É o que impede a trilha de encher de linhas em que a pessoa abriu a
 * tela, clicou em Salvar e não tocou em nada; um log assim fica ilegível
 * justamente quando é preciso achar a alteração que quebrou a conta.
 */
export async function recordChange(input: RecordChangeInput): Promise<void> {
  const diff = diffFields(input.before ?? null, input.after ?? null);
  if (!hasChanges(diff)) return;

  await recordAudit({
    event: input.event,
    target: input.target,
    before: diff.before,
    after: diff.after,
    meta: { ...input.meta, fields: diff.fields },
    tenantId: input.tenantId,
    actor: input.actor,
  });
}

/**
 * Grava uma EXCLUSÃO guardando a linha inteira em `before`, que é o que
 * `revertAuditLog` usa para recriar o registro com o mesmo id. Chamar **antes**
 * do delete, com o registro ainda em mãos: depois ele não existe mais para ser
 * lido.
 */
export async function recordDeletion(input: {
  event: AuditEvent;
  target: Target;
  /** A linha completa, como veio do Prisma. */
  snapshot: Record<string, unknown>;
  meta?: Record<string, unknown>;
  tenantId?: string | null;
}): Promise<void> {
  await recordAudit({
    event: input.event,
    target: input.target,
    before: input.snapshot,
    after: null,
    meta: input.meta,
    tenantId: input.tenantId,
  });
}

// ─────────────────────────────────────────────────────────── internos

type ResolvedActor = {
  id: string | null;
  email: string | null;
  role: string;
  tenantId: string | null;
  impersonated?: boolean;
};

/** Identidade do ator autenticado ou informada por um fluxo de sistema. */
async function resolveActor(explicit: RecordAuditInput["actor"]): Promise<ResolvedActor> {
  if (explicit) {
    return {
      id: explicit.id ?? null,
      email: explicit.email ?? null,
      role: explicit.role ?? "SYSTEM",
      tenantId: null,
    };
  }

  try {
    const session = await auth();
    if (!session?.user) {
      return { id: null, email: null, role: "SYSTEM", tenantId: null };
    }
    // Superadmin no painel de um cliente: o evento é da conta do cliente.
    const support = session.user.role === "SUPERADMIN" ? await getSupportAccess(session.user.id) : null;

    return {
      id: session.user.id ?? null,
      email: session.user.email ?? null,
      role: session.user.role ?? "OWNER",
      tenantId: support?.tenantId ?? session.user.tenantId ?? null,
      impersonated: Boolean(support),
    };
  } catch {
    return { id: null, email: null, role: "SYSTEM", tenantId: null };
  }
}

/** Nome do tenant congelado na linha — sobrevive à exclusão da conta. */
async function tenantNameOf(tenantId: string, db: AuditWriter): Promise<string | null> {
  try {
    const tenant = await db.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true },
    });
    return tenant?.name ?? null;
  } catch {
    return null;
  }
}

/**
 * `requestContext()` lê `headers()`, que só existe dentro de uma request. Num
 * worker ou num job, chamá-la lança — e o log não pode cair por causa disso.
 */
async function safeRequestContext() {
  try {
    return await requestContext();
  } catch {
    return null;
  }
}

/** Passa pelo redator antes de virar coluna Json. */
function toJson(value: unknown) {
  if (value === undefined || value === null) return undefined;
  return redactSnapshot(value) as object;
}

/** Reexport para quem só precisa do catálogo. */
export { AUDIT_EVENTS };
