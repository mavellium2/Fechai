import { Prisma } from "@prisma/client";
import { hasPermission } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { logProtectedFailure } from "@/lib/protected-log";
import type { Member } from "@/lib/session";
import { tryRecordAudit } from "@/modules/audit/log";
import {
  RETENTION_MAX_DAYS,
  RETENTION_MIN_DAYS,
  RETENTION_THRESHOLD_FIELDS,
  retentionThresholdsSchema,
  type RetentionThresholds,
} from "@/modules/audit/retention-shape";

const THRESHOLD_SELECT = { conversationDays: true, audioDays: true, auditDays: true } as const;
const DISABLED: RetentionThresholds = { conversationDays: null, audioDays: null, auditDays: null };
const SAVED = { ok: true } as const;
const FORBIDDEN = { ok: false, error: "Somente o Dono da conta pode definir os prazos de simulação." } as const;
const WRITE_FAILED = { ok: false, error: "Não foi possível salvar os prazos. Tente novamente." } as const;
const MAX_ATTEMPTS = 3;

export type RetentionPolicy = RetentionThresholds & { revision: number; lastPreviewAt: Date | null };
type SaveResult = { ok: true } | { ok: false; error: string };

export async function getRetentionPolicy(tenantId: string): Promise<RetentionPolicy | null> {
  if (!tenantId) return null;
  return prisma.retentionPolicy.findFirst({
    where: { tenantId, tenant: { status: "active" } },
    select: { ...THRESHOLD_SELECT, revision: true, lastPreviewAt: true },
  });
}

export async function saveRetentionPolicy(tenantId: string, member: Member, input: unknown): Promise<SaveResult> {
  if (!tenantId || !member?.userId || member.tenantId !== tenantId || member.actorUserId !== member.userId
    || member.impersonating || member.teamRole !== "OWNER" || !hasPermission(member, "conta:gerenciar")) {
    return FORBIDDEN;
  }

  const parsed = retentionThresholdsSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: `Informe uma quantidade inteira de ${RETENTION_MIN_DAYS} a ${RETENTION_MAX_DAYS.toLocaleString("pt-BR")} dias ou deixe a categoria em branco.` };
  }
  const after = parsed.data;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const owner = await tx.user.findFirst({
          where: { id: member.userId, tenantId, active: true, role: "OWNER", teamRole: "OWNER", tenant: { status: "active" } },
          select: { id: true },
        });
        if (!owner) return FORBIDDEN;

        const before = await tx.retentionPolicy.findUnique({ where: { tenantId }, select: THRESHOLD_SELECT }) ?? DISABLED;
        if (RETENTION_THRESHOLD_FIELDS.every((field) => before[field] === after[field])) return SAVED;

        const saved = await tx.retentionPolicy.upsert({
          where: { tenantId },
          create: { tenantId, ...after, revision: 1 },
          update: { ...after, revision: { increment: 1 }, lastPreviewAt: null },
          select: { revision: true },
        });
        const recorded = await tryRecordAudit({
          event: "privacy.retention_policy_saved",
          tenantId,
          actor: { id: owner.id, role: "OWNER" },
          target: { type: "RetentionPolicy", id: tenantId },
          before,
          after,
          meta: { revision: saved.revision },
        }, tx);
        if (!recorded) throw new Error("A auditoria é necessária para salvar os prazos.");
        return SAVED;
      }, { isolationLevel: "Serializable" });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2034" || error.code === "P2002")
        && attempt < MAX_ATTEMPTS) continue;
      logProtectedFailure("[retenção] não foi possível registrar os prazos de simulação");
      return WRITE_FAILED;
    }
  }
  return WRITE_FAILED;
}
