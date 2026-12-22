import { prisma } from "@/lib/prisma";
import { monthRangeUtc } from "@/lib/time";
import type { ClinicorpAgenda } from "@/modules/scheduling/clinicorp";
import type { ReminderStatus } from "@/modules/scheduling/reminder-status";

/** "origem|início" → situação do lembrete de cada consulta do mês, e quando algum mudou. */
export async function loadReminderStatuses(tenantId: string, year: number, month: number, timezone: string) {
  const confirmationRange = monthRangeUtc(year, month, timezone);
  const confirmationRows = await prisma.reminderDispatch.findMany({ where: { tenantId,
    startsAt: { gte: confirmationRange.start, lt: confirmationRange.end } },
    orderBy: { updatedAt: "asc" }, select: { sourceKey: true, startsAt: true, state: true, reason: true, provider: true, deliveryStatus: true, acceptedAt: true, updatedAt: true } });
  const confirmationStatuses = new Map<string, ReminderStatus>(confirmationRows.map((r) => [`${r.sourceKey}|${r.startsAt.getTime()}`, {
    state: r.state, reason: r.reason, provider: r.provider, deliveryStatus: r.deliveryStatus, at: (r.acceptedAt ?? r.updatedAt).toISOString(),
  }]));
  const lastUpdate = confirmationRows.reduce<Date | null>((max, row) => !max || row.updatedAt > max ? row.updatedAt : max, null);
  return { statuses: confirmationStatuses, lastUpdate };
}

/**
 * "id|início" → quando saiu o lembrete de cada consulta do Clinicorp (ver
 * workers/follow-up-worker/clinicorp-reminders.ts). Só o que saiu de fato, e
 * pelo horário também: remarcada lá, o envio da data antiga não vale.
 */
export async function sentClinicorpReminders(tenantId: string, agenda: ClinicorpAgenda): Promise<Map<string, Date>> {
  if (agenda.status !== "ok" || agenda.items.length === 0) return new Map();
  const rows = await prisma.clinicorpReminder.findMany({
    where: { tenantId, clinicorpAppointmentId: { in: agenda.items.map((item) => item.id) }, reminderSentAt: { not: null } },
    select: { clinicorpAppointmentId: true, reminderSentAt: true, startsAt: true },
  });
  return new Map(rows.map((r) => [`${r.clinicorpAppointmentId}|${r.startsAt.getTime()}`, r.reminderSentAt!]));
}
