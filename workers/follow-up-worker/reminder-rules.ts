import type { ReminderRule, ScheduleConfig } from "../../src/modules/scheduling/config";
import { parseReminderOverride } from "../../src/modules/scheduling/reminder-override";
import type { CampaignRules } from "../../src/modules/campaigns/rules";
import { dayKeyInZone, partsInZone, zonedTimeToUtc } from "../../src/modules/scheduling/time";

/** Regras de calendário dos lembretes. Só funções puras: sem banco, sem envio. */

type ReminderCandidate = {
  status: string;
  startsAt: Date;
  remindersSent: number[];
};

/** Instante de disparo no fuso da agenda; sem horário fixo, duração exata. */
export function reminderDueAt(startsAt: Date, rule: ReminderRule, timezone: string): Date {
  if (!rule.sendTime) return new Date(startsAt.getTime() - rule.minutesBefore * 60_000);
  const local = partsInZone(startsAt, timezone);
  const day = new Date(Date.UTC(local.year, local.month - 1, local.day - rule.minutesBefore / 1440));
  const [hour, minute] = rule.sendTime.split(":").map(Number);
  return zonedTimeToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), hour, minute, timezone);
}

/** Lembretes de dias/semanas só valem no dia local previsto, inclusive no envio manual. */
export function isReminderSendDay(startsAt: Date, rule: ReminderRule, now: Date, timezone: string): boolean {
  return rule.minutesBefore < 1440 ||
    dayKeyInZone(now, timezone) === dayKeyInZone(reminderDueAt(startsAt, rule, timezone), timezone);
}

function reminderExpiresAt(startsAt: Date, rule: ReminderRule, timezone: string): Date {
  if (rule.minutesBefore < 1440) return startsAt;
  const day = partsInZone(reminderDueAt(startsAt, rule, timezone), timezone);
  return zonedTimeToUtc(day.year, day.month, day.day + 1, 0, 0, timezone);
}

/**
 * Quais disparos estão vencidos agora, do mais distante para o mais próximo.
 *
 * A janela começa em `reminderDueAt` (antecedência exata ou horário local fixo)
 * e termina no fim do dia local previsto para lembretes de dias/semanas,
 * ou em `startsAt` para os de minutos/horas. Não recuperamos a confirmação
 * da véspera no dia da consulta, mesmo que ela ainda não tenha começado.
 * Quem ficou para trás é fechado sem enviar (ver `scanAndSendReminders`), senão
 * a mesma consulta seria reavaliada em todo ciclo para sempre.
 */
export function dueReminders(
  appt: ReminderCandidate,
  reminders: ReminderRule[],
  now: Date,
  timezone = "America/Sao_Paulo",
): ReminderRule[] {
  if (appt.status !== "scheduled") return [];
  if (appt.startsAt.getTime() <= now.getTime()) return [];
  const sent = new Set(appt.remindersSent);
  return reminders
    .filter((r) => !sent.has(r.minutesBefore))
    .filter((r) => now.getTime() >= reminderDueAt(appt.startsAt, r, timezone).getTime())
    .filter((r) => now.getTime() < reminderExpiresAt(appt.startsAt, r, timezone).getTime())
    .sort((a, b) => b.minutesBefore - a.minutesBefore);
}

/**
 * Disparos que perderam a janela: a consulta já passou, ou o horário deles
 * ficou para trás enquanto o worker estava fora. São fechados sem enviar.
 *
 * Por que fechar em vez de ignorar: `remindersSent` é o que impede reavaliar
 * a mesma consulta para sempre. E por que não enviar: "sua consulta é amanhã"
 * chegando depois da consulta é pior do que lembrete nenhum.
 */
export function staleReminders(
  appt: ReminderCandidate,
  reminders: ReminderRule[],
  now: Date,
  timezone = "America/Sao_Paulo",
): ReminderRule[] {
  const sent = new Set(appt.remindersSent);
  const pending = reminders.filter((r) => !sent.has(r.minutesBefore));
  if (appt.status !== "scheduled" || appt.startsAt.getTime() <= now.getTime()) return pending;
  return pending.filter((r) => now.getTime() >= reminderExpiresAt(appt.startsAt, r, timezone).getTime());
}

/**
 * Os lembretes que valem para esta consulta: os dela; senão os da campanha em
 * vigor do lead (desligados ou personalizados); senão os gerais da conta.
 *
 * O override da consulta vence a campanha: é a escolha explícita de alguém da
 * equipe para AQUELA consulta. A campanha só substitui o padrão da conta.
 */
export function remindersFor(
  appt: { reminderOverride: unknown },
  cfg: Pick<ScheduleConfig, "reminderEnabled" | "reminders">,
  campaign?: Pick<CampaignRules, "reminders" | "customReminders"> | null,
): ReminderRule[] {
  const override = parseReminderOverride(appt.reminderOverride);
  // Lista vazia no override é uma escolha ("esta consulta não recebe
  // lembrete"), diferente de não ter override. Por isso `!== null`, e não
  // um `||` que trataria vazio como ausente.
  if (override !== null) return override;
  if (campaign?.reminders === "off") return [];
  if (campaign?.reminders === "custom") return campaign.customReminders;
  return cfg.reminderEnabled ? cfg.reminders : [];
}
