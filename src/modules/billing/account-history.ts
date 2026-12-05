import { prisma } from "@/lib/prisma";
import { AUDIT_EVENTS } from "@/modules/audit/events";

/** Consumo mês a mês e mudanças de plano, para a ficha. Quem chama já conferiu `requireSuperadmin`. */

const EVENTS = ["admin.plan_changed", "admin.price_agreement_changed", "admin.price_override_changed", "admin.usage_limit_changed", "admin.team_limits_changed", "admin.trial_changed"];
const MONTHS = 6;

export async function messagesByMonth(tenantId: string, since: Date, now = new Date()) {
  const starts = Array.from({ length: MONTHS }, (_, index) => new Date(now.getFullYear(), now.getMonth() - (MONTHS - 1 - index), 1))
    // Mês anterior à conta não é "zero mensagens".
    .filter((start) => start >= new Date(since.getFullYear(), since.getMonth(), 1));
  return Promise.all(starts.map(async (start) => ({
    start,
    // A mesma conta da cota (`usage.ts`): respostas da IA em conversas reais.
    used: await prisma.message.count({
      where: { conversation: { tenantId, isTest: false }, role: "assistant", sentBy: "agent", createdAt: { gte: start, lt: new Date(start.getFullYear(), start.getMonth() + 1, 1) } },
    }),
  })));
}

export async function planChanges(tenantId: string) {
  const rows = await prisma.auditLog.findMany({
    where: { tenantId, event: { in: EVENTS } }, orderBy: { createdAt: "desc" }, take: 20,
    select: { id: true, event: true, createdAt: true, actorEmail: true, targetLabel: true },
  });
  return rows.map((row) => ({
    id: row.id, at: row.createdAt, by: row.actorEmail,
    label: (AUDIT_EVENTS as Record<string, { label: string }>)[row.event]?.label ?? row.event,
    detail: row.event === "admin.price_agreement_changed" ? row.targetLabel : null,
  }));
}
