import { pausedDue, type ReminderPause } from "../../src/modules/campaigns/reminder-pause";
import type { ReminderRule } from "../../src/modules/scheduling/config";
import { dueReminders, isReminderSendDay, reminderDueAt, staleReminders } from "./reminder-rules";

export type ReminderPlan =
  /** Nada vence agora; `expired` perdeu a janela e é fechado sem envio. */
  | { kind: "nothing_due"; expired: number[] }
  | { kind: "already_sent" }
  | { kind: "due"; toSend: ReminderRule; closing: number[] };

/**
 * Decide qual disparo sai agora. Pura.
 *
 * `operation` só existe quando alguém da equipe escolheu a consulta: o envio
 * explícito pode antecipar a hora, nunca o dia do modelo.
 */
export function planReminder(input: {
  appt: { status: string; startsAt: Date; remindersSent: number[] };
  rules: ReminderRule[];
  now: Date;
  timezone: string;
  pauses: ReminderPause[];
  operation?: "send" | "manual";
}): ReminderPlan {
  const { appt, rules, now, timezone, pauses, operation } = input;
  const expired = staleReminders(appt, rules, now, timezone).map((r) => r.minutesBefore);
  // O disparo que venceu durante a pausa não sai depois que ela acaba.
  const dueNow = dueReminders(operation ? { ...appt, remindersSent: [] } : appt, rules, now, timezone)
    .filter((r) => !pausedDue(pauses, reminderDueAt(appt.startsAt, r, timezone)));
  const available = operation === "send"
    ? rules.filter((r) => isReminderSendDay(appt.startsAt, r, now, timezone)) : rules;
  const anticipated = Boolean(operation) && !dueNow.length;
  const due = anticipated ? available : dueNow;
  if (due.length === 0) return { kind: "nothing_due", expired };

  // Vários disparos vencidos de uma vez (worker parado, ou dois lembretes
  // muito próximos): manda só o MAIS PRÓXIMO da consulta e fecha os outros.
  // Três mensagens seguidas dizendo "é daqui a uma semana / é amanhã / é em
  // duas horas" chegariam juntas, todas desatualizadas menos a última.
  const [toSend] = [...due].sort((a, b) => anticipated ? b.minutesBefore - a.minutesBefore : a.minutesBefore - b.minutesBefore);
  if (operation && appt.remindersSent.includes(toSend.minutesBefore)) return { kind: "already_sent" };
  const closing = [...new Set([
    ...expired,
    ...(anticipated ? [toSend.minutesBefore] : due.map((r) => r.minutesBefore)),
  ])];
  return { kind: "due", toSend, closing };
}
