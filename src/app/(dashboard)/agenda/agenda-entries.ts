import { dayKeyInZone } from "@/lib/time";
import type { ClinicorpAgenda, ClinicorpAgendaItem } from "@/modules/scheduling/clinicorp";
import type { IcloudAgenda, IcloudAgendaItem } from "@/modules/scheduling/icloud";
import { placeIcloudItems } from "@/modules/scheduling/icloud-agenda-view";
import type { listMonthAppointmentReschedules, listMonthAppointments } from "@/modules/scheduling/repository";
import type { DayEntry } from "./DayPanel";

/** As agendas de fora que a página espera juntas: Clinicorp e Calendário da Apple. */
export type ExternalAgendas = [ClinicorpAgenda, IcloudAgenda];

type MonthAppointments = Awaited<ReturnType<typeof listMonthAppointments>>;
type Reschedules = Awaited<ReturnType<typeof listMonthAppointmentReschedules>>;

export function groupReschedulesByDay(reschedules: Reschedules, timezone: string): Map<string, Reschedules> {
  const historyByDay = new Map<string, Reschedules>();
  for (const row of reschedules) {
    const key = dayKeyInZone(row.startsAt, timezone);
    historyByDay.set(key, [...(historyByDay.get(key) ?? []), row]);
  }
  return historyByDay;
}

/**
 * Junta os compromissos do fechai com as agendas de fora: quantos há em cada
 * dia e a lista do dia aberto. `agendas: null` = as externas ainda não chegaram.
 */
export function monthEntries({ agendas, month: { rows: monthRows, byDay }, reschedules, historyByDay, selectedKey, timezone }: {
  agendas: ExternalAgendas | null;
  month: MonthAppointments;
  reschedules: Reschedules;
  historyByDay: Map<string, Reschedules>;
  selectedKey: string | null;
  timezone: string;
}) {
  const agenda = agendas?.[0] ?? null;
  const phone = agendas?.[1] ?? null;
  // O que o fechai já espelhou lá aparece uma vez só: como o nosso
  // compromisso, que tem lembretes e ações.
  const mirrored = new Set([...monthRows, ...reschedules].map((row) => row.clinicorpAppointmentId).filter(Boolean));
  const clinicorpByDay = new Map<string, ClinicorpAgendaItem[]>();
  if (agenda?.status === "ok") {
    for (const item of agenda.items) {
      if (mirrored.has(item.id)) continue;
      const key = dayKeyInZone(item.startsAt, timezone);
      clinicorpByDay.set(key, [...(clinicorpByDay.get(key) ?? []), item]);
    }
  }

  // Eventos do iPhone: os de fora, o que o fechai mesmo enviou (que não repete)
  // e o aviso de "horário alterado no iPhone" — ver `placeIcloudItems`.
  const { byDay: icloudByDay, movedOnPhone } = phone?.status === "ok"
    ? placeIcloudItems(
        phone.items,
        monthRows,
        reschedules.map((r) => r.appointmentId),
        timezone,
      )
    : { byDay: new Map<string, IcloudAgendaItem[]>(), movedOnPhone: new Map<string, Date>() };

  const countByDay = new Map<string, number>();
  for (const [key, rows] of [...byDay, ...clinicorpByDay, ...icloudByDay, ...historyByDay]) {
    countByDay.set(key, (countByDay.get(key) ?? 0) + rows.length);
  }

  const entries: DayEntry[] = selectedKey
    ? [
        ...(byDay.get(selectedKey) ?? []).map((appointment) => ({ kind: "fechai" as const, at: appointment.startsAt, appointment })),
        ...(historyByDay.get(selectedKey) ?? []).map((history) => ({ kind: "reschedule" as const, at: history.startsAt, history })),
        ...(clinicorpByDay.get(selectedKey) ?? []).map((item) => ({ kind: "clinicorp" as const, at: item.startsAt, item })),
        ...(icloudByDay.get(selectedKey) ?? []).map((item) => ({ kind: "icloud" as const, at: item.startsAt, item })),
      ].sort((a, b) => a.at.getTime() - b.at.getTime())
    : [];
  return { countByDay, entries, movedOnPhone };
}

/** O que há no nosso banco para o mês, no formato que `agendaVersion` compara. */
export function localAgendaState(monthRows: MonthAppointments["rows"], reschedules: Reschedules, reminderUpdate: Date | null) {
  return {
    historyCount: reschedules.length,
    historyUpdate: reschedules.reduce<Date | null>((max, row) => !max || row.createdAt > max ? row.createdAt : max, null),
    reminderUpdate,
    count: monthRows.length,
    lastUpdate: monthRows.reduce<Date | null>((max, row) => (!max || row.updatedAt > max ? row.updatedAt : max), null),
  };
}
