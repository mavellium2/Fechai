import type { CampaignRules } from "../../src/modules/campaigns/rules";
import { listClinicorpAgendas, listClinicorpCategories, type ClinicorpAgendaItem } from "../../src/modules/scheduling/clinicorp";
import { clinicorpConfirmationSkip } from "../../src/modules/scheduling/clinicorp-skip";
import { clinicorpReminderFor, DEFAULT_REMINDER_MINUTES, type ScheduleConfig } from "../../src/modules/scheduling/config";
import { parseReminderOverride } from "../../src/modules/scheduling/reminder-override";
import { dayKeyInZone, partsInZone } from "../../src/lib/time";
import { tenantClinicorpBusinesses } from "../../src/modules/units/units";
import { isReminderSendDay } from "./reminder-rules";
import type { ReminderAppointment } from "./reminder-scan-data";

/** A regra por profissional do Clinicorp aplicada às consultas espelhadas na agenda do fechai. */

export type SpecialReminder = NonNullable<ReturnType<typeof clinicorpReminderFor>>;
/** Leituras da agenda do Clinicorp já feitas nesta varredura, por conta e dia. */
export type ClinicorpDays = Map<string, Promise<Awaited<ReturnType<typeof readClinicorpReminderDay>>>>;

async function readClinicorpReminderDay(tenantId: string, day: string, timezone: string, fresh = false) {
  const businesses = await tenantClinicorpBusinesses(tenantId);
  const [agenda, categories] = await Promise.all([
    listClinicorpAgendas(tenantId, day, day, timezone, businesses, { fresh }),
    listClinicorpCategories(tenantId),
  ]);
  if (agenda.status !== "ok") return null;
  return {
    items: new Map(agenda.items.map((item) => [item.id, item])),
    categories: new Map(categories.ok ? categories.data.map((category) => [category.id, category.name]) : []),
  };
}

function clinicorpCategory(item: ClinicorpAgendaItem, categories: Map<string, string>) {
  return item.categoryId ? categories.get(item.categoryId) : item.category;
}

function mayHaveSpecialRule(
  appt: ReminderAppointment, cfg: ScheduleConfig, campaign: CampaignRules | undefined, now: Date, explicit: boolean,
): appt is ReminderAppointment & { clinicorpAppointmentId: string } {
  const rule = cfg.reminderEnabled ? cfg.clinicorpReminderRule : undefined;
  if (!appt.clinicorpAppointmentId || !rule?.enabled || parseReminderOverride(appt.reminderOverride) !== null) return false;
  if (campaign?.reminders === "off" || campaign?.reminders === "custom") return false;
  return partsInZone(appt.startsAt, cfg.timezone).weekday === rule.weekday &&
    (explicit || isReminderSendDay(appt.startsAt, {
      minutesBefore: DEFAULT_REMINDER_MINUTES, sendTime: rule.sendTime, template: rule.template,
    }, now, cfg.timezone));
}

/**
 * A regra especial desta consulta. `null` quando a agenda do Clinicorp não pôde
 * ser lida ou não confirma a consulta: nesse caso nada sai nesta volta, nem o geral.
 */
export async function resolveSpecialReminder(
  appt: ReminderAppointment, cfg: ScheduleConfig, campaign: CampaignRules | undefined, now: Date, explicit: boolean, days: ClinicorpDays,
): Promise<{ remote?: ClinicorpAgendaItem; special: SpecialReminder | null } | null> {
  if (!mayHaveSpecialRule(appt, cfg, campaign, now, explicit)) return { special: null };
  const day = dayKeyInZone(appt.startsAt, cfg.timezone);
  const cacheKey = `${appt.tenantId}:${day}`;
  let reading = days.get(cacheKey);
  if (!reading) {
    reading = readClinicorpReminderDay(appt.tenantId, day, cfg.timezone).catch(() => null);
    days.set(cacheKey, reading);
  }
  const clinicorpDay = await reading;
  const remote = clinicorpDay?.items.get(appt.clinicorpAppointmentId);
  if (!clinicorpDay || !remote || remote.canceled || remote.startsAt.getTime() !== appt.startsAt.getTime()) return null;
  return { remote, special: clinicorpReminderFor(cfg, remote, clinicorpCategory(remote, clinicorpDay.categories)) };
}

const CHANGED = "A consulta mudou ou não pôde ser conferida no Clinicorp.";

/** Lê a agenda de novo, sem cache. Devolve o motivo para não enviar, ou `null` se tudo segue igual. */
export async function specialReminderBlock(
  tenantId: string, cfg: ScheduleConfig, remote: ClinicorpAgendaItem, special: SpecialReminder | null,
): Promise<string | null> {
  const day = dayKeyInZone(remote.startsAt, cfg.timezone);
  const verifiedDay = await readClinicorpReminderDay(tenantId, day, cfg.timezone, true).catch(() => null);
  const verified = verifiedDay?.items.get(remote.id);
  if (!verifiedDay || !verified || verified.canceled || verified.startsAt.getTime() !== remote.startsAt.getTime()) return CHANGED;
  if (verified.professionalId !== remote.professionalId || verified.categoryId !== remote.categoryId ||
      verified.category !== remote.category) return CHANGED;
  const sameRule = JSON.stringify(clinicorpReminderFor(cfg, verified, clinicorpCategory(verified, verifiedDay.categories))) === JSON.stringify(special);
  // A etiqueta de remarcou, desmarcou ou faltou pode ter sido posta depois da varredura.
  return sameRule ? clinicorpConfirmationSkip(verified) : CHANGED;
}
