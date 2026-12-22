import { loadReminderPauses } from "../../src/modules/campaigns/active";
import { activePause } from "../../src/modules/campaigns/reminder-pause";
import { prisma } from "../../src/lib/prisma";
import { logProtectedFailure } from "../../src/lib/protected-log";
import { listClinicorpAgendas, listClinicorpCategories } from "../../src/modules/scheduling/clinicorp";
import { DEFAULT_REMINDER_MINUTES, type ScheduleConfig } from "../../src/modules/scheduling/config";
import { dayKeyInZone } from "../../src/lib/time";
import { tenantClinicorpBusinesses } from "../../src/modules/units/units";
import { channelsFor, type Channels } from "./clinicorp-channels";
import { sendClinicorpConfirmation } from "./clinicorp-confirmation";
import { loadAccountScheduleConfigs } from "./reminder-config";

export { chooseClinicorpReminderChannel } from "./clinicorp-channels";
export { clinicorpWhatsappPhone, sendClinicorpConfirmation } from "./clinicorp-confirmation";

/**
 * Confirmações das consultas diretas do Clinicorp. Mesmo calendário de regras
 * da agenda local; consultas espelhadas usam a fila local e a mesma chave.
 * QR sem histórico só com opt-in da conta e categoria explicitamente autorizada.
 * Canal conhecido do paciente nunca muda; conversa do QR sem resposta dele ainda
 * não firmou canal e recebe o template da Meta. Claim precede POST; resultado incerto
 * aguarda conferência e não autoriza uma segunda tentativa automática.
 */

/** Guardar o que saiu por mais tempo que isso só enche a tabela. */
const KEEP_SENT_DAYS = 90;

export async function scanAndSendClinicorpReminders(now: Date = new Date()) {
  const result = { tenants: 0, scanned: 0, sent: 0, firstContactSkipped: 0, typeSkipped: 0, unknownTypeSkipped: 0 };
  const configs = await loadAccountScheduleConfigs();

  await prisma.reminderReceipt.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - KEEP_SENT_DAYS * 24 * 60 * 60_000) } } });
  await prisma.clinicorpReminder.deleteMany({
    where: { startsAt: { lt: new Date(now.getTime() - KEEP_SENT_DAYS * 24 * 60 * 60_000) } },
  });

  for (const [tenantId, cfg] of configs) {
    if (!cfg.reminderEnabled || cfg.reminders.length === 0) continue;
    try {
      const channels = await channelsFor(tenantId, cfg);
      if (!channels) continue;
      const counts = await remindTenant(tenantId, cfg, channels, now);
      result.tenants++;
      result.scanned += counts.scanned;
      result.sent += counts.sent;
      result.firstContactSkipped += counts.firstContactSkipped;
      result.typeSkipped += counts.typeSkipped;
      result.unknownTypeSkipped += counts.unknownTypeSkipped;
    } catch {
      // Uma conta com problema não pode calar os lembretes das outras.
      logProtectedFailure("[lembrete clinicorp] conta falhou");
    }
  }
  return result;
}

async function remindTenant(tenantId: string, cfg: ScheduleConfig, channels: Channels, now: Date) {
  const counts = { scanned: 0, sent: 0, firstContactSkipped: 0, typeSkipped: 0, unknownTypeSkipped: 0 };
  // Campanha que pausa os lembretes da conta inteira: nenhuma confirmação sai,
  // nem a da consulta remarcada. Falha de leitura sobe e a conta espera a
  // próxima volta (o try/catch de quem chama não deixa calar as outras contas).
  const pauses = (await loadReminderPauses([tenantId], now)).get(tenantId) ?? [];
  if (activePause(pauses, now)) return counts;
  const maxLead = Math.max(...cfg.reminders.map((r) => r.minutesBefore + (r.sendTime ? 1440 : 0)),
    cfg.clinicorpReminderRule?.enabled ? 2 * DEFAULT_REMINDER_MINUTES : 0);
  // SEG-07: a clínica da integração e a de cada unidade que tem a sua.
  const agenda = await listClinicorpAgendas(tenantId, dayKeyInZone(now, cfg.timezone),
    dayKeyInZone(new Date(now.getTime() + (maxLead + 1440) * 60_000), cfg.timezone), cfg.timezone,
    await tenantClinicorpBusinesses(tenantId), { fresh: true });
  if (agenda.status !== "ok") return counts;
  const upcoming = agenda.items.filter((item) => !item.canceled && item.startsAt > now);
  counts.scanned = upcoming.length;
  const mirrored = await prisma.appointment.findMany({ where: { tenantId, clinicorpAppointmentId: { in: upcoming.map((i) => i.id) } }, select: { clinicorpAppointmentId: true } });
  const ours = new Set(mirrored.map((a) => a.clinicorpAppointmentId));
  const categories = (cfg.reminderAudience === "selected_types" || cfg.clinicorpReminderRule?.enabled) && upcoming.some((i) => i.categoryId)
    ? await listClinicorpCategories(tenantId) : null;
  for (const item of upcoming) {
    if (ours.has(item.id)) continue;
    const category = item.categoryId ? categories?.ok ? categories.data.find((c) => c.id === item.categoryId)?.name : null : item.category;
    const result = await sendClinicorpConfirmation(tenantId, item, cfg, { now, channels, category, pauses });
    if (result.sent) counts.sent++;
    if (result.reason === "channel") counts.firstContactSkipped++;
    if (result.reason === "type") { counts.typeSkipped++; if (!category) counts.unknownTypeSkipped++; }
  }
  return counts;
}
