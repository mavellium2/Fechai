import { prisma } from "../../src/lib/prisma";
import { logProtectedFailure } from "../../src/lib/protected-log";
import { systemScope } from "../../src/lib/tenant-scope";
import { tryRecordAudit } from "../../src/modules/audit/log";
import { getRetentionPreview } from "../../src/modules/privacy/retention-preview";

const BATCH_SIZE = 50;

export async function scanRetentionPreviews(now = new Date()) {
  const startOfDay = new Date(now);
  startOfDay.setUTCHours(0, 0, 0, 0);
  const due = { OR: [{ lastPreviewAt: null }, { lastPreviewAt: { lt: startOfDay } }] };
  const tenant = { status: "active" } as const;
  const totals = { scanned: 0, recorded: 0, failed: 0 };
  let after: string | undefined;

  for (;;) {
    const batch = await systemScope("simulações diárias de retenção das contas ativas", () =>
      prisma.retentionPolicy.findMany({
        where: {
          tenant,
          ...(after && { tenantId: { gt: after } }),
          AND: [due, { OR: [
            { conversationDays: { not: null } }, { audioDays: { not: null } }, { auditDays: { not: null } },
          ] }],
        },
        orderBy: { tenantId: "asc" }, take: BATCH_SIZE,
        select: { tenantId: true, revision: true, conversationDays: true, audioDays: true, auditDays: true },
      }),
    );
    for (const { tenantId, revision, ...thresholds } of batch) {
      totals.scanned++;
      try {
        const preview = await getRetentionPreview(tenantId, thresholds, now);
        if (!preview) continue;

        const recorded = await prisma.$transaction(async (tx) => {
          const result = await tx.retentionPolicy.updateMany({
            where: { tenantId, tenant, revision, ...due },
            data: { lastPreviewAt: now },
          });
          if (!result.count) return false;
          if (!(await tryRecordAudit({
            event: "privacy.retention_preview_completed", tenantId,
            actor: { role: "SYSTEM" }, target: { type: "RetentionPolicy", id: tenantId },
            meta: { mode: "preview", day: startOfDay.toISOString().slice(0, 10), revision, thresholds, ...preview },
          }, tx))) throw new Error("Falha ao auditar a simulação.");
          return true;
        });
        if (recorded) totals.recorded++;
      } catch {
        totals.failed++;
        logProtectedFailure("[retenção] falha na simulação diária");
      }
    }
    if (batch.length < BATCH_SIZE) return totals;
    after = batch[batch.length - 1].tenantId;
  }
}
