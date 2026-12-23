import { prisma } from "../../src/lib/prisma";
import { loadCampaignReminderOverrides, loadReminderPauses } from "../../src/modules/campaigns/active";
import { reminderPausedBy } from "../../src/modules/campaigns/reminder-pause";
import type { ClinicorpAgendaItem } from "../../src/modules/scheduling/clinicorp";
import type { ReminderRule, ScheduleConfig } from "../../src/modules/scheduling/config";
import { parseReminderOverride } from "../../src/modules/scheduling/reminder-override";
import { isPhoneBlocked } from "../../src/modules/whatsapp/blocklist";
import { specialReminderBlock, type SpecialReminder } from "./reminder-clinicorp-rule";
import { loadAccountScheduleConfigs } from "./reminder-config";
import { reminderDueAt, remindersFor } from "./reminder-rules";
import { reminderAppointmentFilters, type ReminderAppointment, type ReminderTarget } from "./reminder-scan-data";
import { NOT_INSTAGRAM_PHONE } from "../../src/lib/contact-channel";

/**
 * Conferências feitas DEPOIS de reservar o envio e antes de enviar. Entre a
 * varredura e a reserva a equipe pode ter mudado consulta, regra ou campanha.
 * Cada função devolve o motivo para não enviar, ou `null`.
 */

export type PreparedReminder = {
  appt: ReminderAppointment;
  phone: string;
  cfg: ScheduleConfig;
  now: Date;
  target?: ReminderTarget;
  toSend: ReminderRule;
  generalRules: ReminderRule[];
  special: SpecialReminder | null;
  remote?: ClinicorpAgendaItem;
};

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

async function appointmentUnchanged({ appt, phone, cfg, target }: PreparedReminder): Promise<boolean> {
  const currentConfig = (await loadAccountScheduleConfigs(appt.tenantId)).get(appt.tenantId);
  const current = await prisma.appointment.findFirst({
    where: { id: appt.id, tenantId: appt.tenantId, status: "scheduled", startsAt: appt.startsAt,
      lead: { isTest: false, phone: NOT_INSTAGRAM_PHONE }, AND: reminderAppointmentFilters(target) },
    include: { lead: true },
  });
  if (!currentConfig || !sameJson(currentConfig, cfg) || !current) return false;
  return current.leadId === appt.leadId && current.lead?.phone === phone &&
    current.clinicorpAppointmentId === appt.clinicorpAppointmentId &&
    sameJson(current.reminderOverride, appt.reminderOverride) &&
    current.serviceType === appt.serviceType && !(await isPhoneBlocked(appt.tenantId, phone));
}

/** A conta e a consulta podem estar intactas mesmo se a regra da campanha mudou no meio da varredura. */
async function campaignUnchanged({ appt, cfg, now, special, generalRules }: PreparedReminder, leadId: string): Promise<boolean> {
  const latest = await loadCampaignReminderOverrides([appt.tenantId], now, { leadId }).catch(() => null);
  if (!latest) return false;
  const campaign = latest.get(leadId);
  if (special && (campaign?.reminders === "off" || campaign?.reminders === "custom")) return false;
  return sameJson(remindersFor(appt, cfg, campaign), generalRules);
}

/** A pausa pode ter sido ligada depois que a varredura começou: releia. */
export async function pauseBlockReason(tenantId: string, dueAt: Date, now: Date): Promise<string | null> {
  const latestPauses = await loadReminderPauses([tenantId], now).catch(() => null);
  if (!latestPauses) return "A pausa de lembretes das campanhas não pôde ser conferida.";
  const pause = reminderPausedBy(latestPauses.get(tenantId) ?? [], dueAt, now);
  return pause ? `Lembretes pausados pela campanha ${pause.name}.` : null;
}

export async function recheckReminder(prepared: PreparedReminder): Promise<string | null> {
  const { appt, cfg, now, target, toSend, special, remote } = prepared;
  if (!(await appointmentUnchanged(prepared))) return "A configuração ou a consulta mudou. Confira os dados antes do envio.";
  const changed = remote ? await specialReminderBlock(appt.tenantId, cfg, remote, special) : null;
  if (changed) return changed;
  if (target) return null;
  if (appt.leadId && parseReminderOverride(appt.reminderOverride) === null && !(await campaignUnchanged(prepared, appt.leadId))) {
    return "A regra de lembretes da campanha mudou ou não pôde ser conferida.";
  }
  return pauseBlockReason(appt.tenantId, reminderDueAt(appt.startsAt, toSend, cfg.timezone), now);
}
