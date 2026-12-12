import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { RETENTION_MAX_DAYS, RETENTION_MIN_DAYS, retentionThresholdsSchema } from "../../src/modules/privacy/retention-shape";
import { tryRecordAudit } from "../../src/modules/audit/log";

const id = z.string().regex(/^[a-z0-9_-]{1,100}$/i);
const decision = z.string().regex(/^[A-Z][A-Z0-9_-]{0,30}-[0-9]{1,12}$/);
const clinic = retentionThresholdsSchema.extend({
  tenantId: id,
  revision: z.number().int().positive(),
  decision,
  exceptLeadIds: z.array(id).default([]),
}).strict();
const approvals = z.object({
  clinics: z.array(clinic).default([]),
  loginAttempts: z.object({
    days: z.number().int().min(RETENTION_MIN_DAYS).max(RETENTION_MAX_DAYS),
    decision,
  }).strict().optional(),
}).strict().refine(({ clinics }) => new Set(clinics.map((item) => item.tenantId)).size === clinics.length);

export type RetentionApproval = z.infer<typeof clinic>;

export function readRetentionApprovals() {
  if (process.env.PRIVACY_RETENTION_EXECUTE !== "true") return null;
  try {
    const config = approvals.parse(JSON.parse(process.env.PRIVACY_RETENTION_APPROVALS ?? ""));
    if (config.clinics.length || config.loginAttempts) return config;
  } catch {
    // Nunca propagar o valor, os IDs ou o erro do parser para a fila.
  }
  throw new Error("A configuração de retenção aprovada é inválida.");
}

export function retentionCutoff(now: Date, days: number) {
  return new Date(now.getTime() - days * 86_400_000);
}

/** A aprovação externa vale apenas para a revisão que o Dono salvou e o worker simulou hoje. */
export async function lockRetentionApproval(tx: Prisma.TransactionClient, approval: RetentionApproval, now: Date) {
  const today = new Date(now);
  today.setUTCHours(0, 0, 0, 0);
  const rows = await tx.$queryRaw<{ tenantId: string }[]>`
    SELECT p."tenantId" FROM "RetentionPolicy" p JOIN "Tenant" t ON t.id = p."tenantId"
    WHERE p."tenantId" = ${approval.tenantId} AND t.status = 'active'
      AND p.revision = ${approval.revision}
      AND p."conversationDays" IS NOT DISTINCT FROM ${approval.conversationDays}::integer
      AND p."audioDays" IS NOT DISTINCT FROM ${approval.audioDays}::integer
      AND p."auditDays" IS NOT DISTINCT FROM ${approval.auditDays}::integer
      AND (p."lastPreviewAt" AT TIME ZONE 'UTC') BETWEEN ${today}::timestamptz AND ${now}::timestamptz
    FOR SHARE OF p, t
  `;
  return rows.length === 1;
}

export function eligibleConversation({ tenantId, exceptLeadIds }: RetentionApproval) {
  return {
    tenantId, isTest: false, tenant: { status: "active" },
    lead: { tenantId, isTest: false, erasureRequest: null, id: { notIn: exceptLeadIds } },
  } as const;
}

export async function auditRetentionBatch(
  tx: Prisma.TransactionClient,
  { tenantId, revision }: RetentionApproval,
  counts: Record<string, number>,
) {
  if (!await tryRecordAudit({
    event: "privacy.retention_purged", tenantId, actor: { role: "SYSTEM" },
    target: { type: "RetentionPolicy", id: tenantId },
    meta: { mode: "purge", revision, ...counts },
  }, tx)) throw new Error("O expurgo exige auditoria.");
}
