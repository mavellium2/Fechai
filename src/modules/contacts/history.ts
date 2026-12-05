import { dateTimeLabel } from "@/lib/format";
import { dayKeyInZone } from "@/modules/scheduling/time";
import { trailEntry, type TrailRow } from "@/modules/crm/trail-text";
import { attendanceOf, ATTENDANCE_LABELS, KIND_LABELS, parseKind, situationOf } from "@/modules/scheduling/dimensions";

/**
 * Histórico e "pessoas atendidas" de um contato, a partir do que o sistema já
 * registra mais as anotações da equipe. Puro: quem lê o banco é `profile.ts`.
 */

export type ContactAppointment = {
  id: string; title: string; patientName: string | null; procedure: string | null; kind: string | null;
  startsAt: Date; createdAt: Date; updatedAt: Date; status: string; rescheduledAt: Date | null;
  confirmedAt: Date | null; attendance: string; attendanceAt: Date | null;
};

export type HistoryKind = "nota" | "consulta" | "atendimento" | "etapa" | "contato" | "mensagem" | "campanha" | "oportunidade";
export type HistoryEntry = { id: string; at: Date; kind: HistoryKind; title: string; details: string | null; noteId?: string };

export const HISTORY_FILTERS: { value: HistoryKind; label: string }[] = [
  { value: "mensagem", label: "Mensagens" },
  { value: "nota", label: "Anotações" },
  { value: "consulta", label: "Agendamentos" },
  { value: "atendimento", label: "Atendimento" },
  { value: "etapa", label: "Etapas" },
  { value: "oportunidade", label: "Oportunidades" },
  { value: "campanha", label: "Disparos" },
];

export type ContactMessage = { id: string; role: string; content: string; createdAt: Date };

/** Um registro por dia de conversa: mensagem por mensagem esconderia o resto da linha. */
function messageEntries(messages: ContactMessage[]): HistoryEntry[] {
  const days = new Map<string, ContactMessage[]>();
  for (const message of messages) {
    const day = dayKeyInZone(message.createdAt, "America/Sao_Paulo");
    days.set(day, [...(days.get(day) ?? []), message]);
  }
  return [...days].map(([day, list]) => {
    const last = list.reduce((a, b) => (b.createdAt > a.createdAt ? b : a));
    const received = list.filter(({ role }) => role === "user").length;
    const text = last.content.replace(/\s+/g, " ").trim();
    return {
      id: `mensagens:${day}`, at: last.createdAt, kind: "mensagem",
      title: [received ? `${received} recebida${received === 1 ? "" : "s"}` : null,
        list.length - received ? `${list.length - received} enviada${list.length - received === 1 ? "" : "s"}` : null].filter(Boolean).join(" · "),
      details: text ? `Última: ${text.length > 140 ? `${text.slice(0, 140)}…` : text}` : null,
    };
  });
}

export function appointmentSubject(item: ContactAppointment): string {
  const kind = parseKind(item.kind);
  return item.procedure?.trim() || (kind ? KIND_LABELS[kind] : item.title.trim() || "Agendamento");
}

function appointmentEntries(item: ContactAppointment): HistoryEntry[] {
  const details = [appointmentSubject(item), item.patientName?.trim() ? `Atendido: ${item.patientName.trim()}` : null]
    .filter(Boolean).join(" · ");
  const when = dateTimeLabel(item.startsAt);
  const entry = (suffix: string, at: Date, title: string): HistoryEntry => ({ id: `${item.id}:${suffix}`, at, kind: "consulta", title, details });
  const attendance = attendanceOf(item);
  return [
    entry("marcado", item.createdAt, `Agendamento marcado para ${when}`),
    ...(item.rescheduledAt ? [entry("remarcado", item.rescheduledAt, `Remarcado para ${when}`)] : []),
    ...(item.confirmedAt ? [entry("confirmado", item.confirmedAt, `Presença confirmada para ${when}`)] : []),
    ...(situationOf(item) === "canceled" ? [entry("cancelado", item.updatedAt, `Agendamento de ${when} cancelado`)] : []),
    ...(attendance !== "unknown" ? [entry("presenca", item.attendanceAt ?? item.startsAt, `${ATTENDANCE_LABELS[attendance]} em ${when}`)] : []),
  ];
}

export function buildContactHistory(input: {
  lead: { createdAt: Date; disqualifiedAt: Date | null };
  firstMessageAt: Date | null;
  notes: { id: string; text: string; authorLabel: string; createdAt: Date }[];
  appointments: ContactAppointment[];
  transitions: { id: string; createdAt: Date; fromStage: { name: string } | null; toStage: { name: string } | null; lossReasonLabel: string | null }[];
  trail: (TrailRow & { id: string; createdAt: Date })[];
  names: Map<string, string>;
  messages?: ContactMessage[];
  broadcasts?: { id: string; sentAt: Date | null; campaign: { name: string } }[];
  opportunities?: { id: string; title: string; openedAt: Date; closedAt: Date | null; stage: { name: string; pipeline: { name: string } } }[];
}): HistoryEntry[] {
  const { lead, firstMessageAt } = input;
  const own = (id: string, at: Date, title: string): HistoryEntry => ({ id, at, kind: "contato", title, details: null });
  return [
    own("entrada", lead.createdAt, "Entrou como contato"),
    ...(firstMessageAt ? [own("primeira-mensagem", firstMessageAt, "Primeira mensagem na conversa")] : []),
    ...(lead.disqualifiedAt ? [own("desqualificado", lead.disqualifiedAt, "Marcado como fora do perfil de cliente")] : []),
    ...input.notes.map((note): HistoryEntry => ({ id: note.id, noteId: note.id, at: note.createdAt, kind: "nota", title: note.text, details: note.authorLabel })),
    ...input.appointments.flatMap(appointmentEntries),
    ...messageEntries(input.messages ?? []),
    ...(input.broadcasts ?? []).flatMap((item): HistoryEntry[] => item.sentAt
      ? [{ id: item.id, at: item.sentAt, kind: "campanha", title: `Recebeu o disparo ${item.campaign.name}`, details: null }] : []),
    ...(input.opportunities ?? []).flatMap((item): HistoryEntry[] => [
      { id: `${item.id}:aberta`, at: item.openedAt, kind: "oportunidade", title: `Oportunidade aberta: ${item.title}`, details: item.stage.pipeline.name },
      ...(item.closedAt ? [{ id: `${item.id}:fechada`, at: item.closedAt, kind: "oportunidade" as const, title: `${item.title}: ${item.stage.name}`, details: item.stage.pipeline.name }] : []),
    ]),
    ...input.transitions.map((event): HistoryEntry => ({
      id: event.id, at: event.createdAt, kind: "etapa",
      title: [event.fromStage?.name, event.toStage?.name ?? "Etapa indisponível"].filter(Boolean).join(" → "),
      details: event.lossReasonLabel,
    })),
    ...input.trail.map((event): HistoryEntry => ({
      id: event.id, at: event.createdAt,
      kind: event.event === "crm.stage_changed" || event.event === "crm.lost_reason_set" ? "etapa" : "atendimento",
      ...trailEntry(event, input.names),
    })),
  ].sort((a, b) => +b.at - +a.at || b.id.localeCompare(a.id));
}

export type AttendedPerson = { name: string; appointments: number; lastAt: Date; lastSubject: string };

/**
 * Quem foi atendido por este número. O contato é quem conversa; ele pode marcar
 * para um filho ou outra pessoa (`Appointment.patientName`). Cancelados não contam.
 */
export function attendedPeople(appointments: ContactAppointment[]): AttendedPerson[] {
  const people = new Map<string, AttendedPerson>();
  for (const item of [...appointments].sort((a, b) => +b.startsAt - +a.startsAt)) {
    const name = item.patientName?.trim().replace(/\s+/g, " ");
    if (!name || situationOf(item) === "canceled") continue;
    const key = name.toLocaleLowerCase("pt-BR");
    const found = people.get(key);
    if (found) found.appointments += 1;
    else people.set(key, { name, appointments: 1, lastAt: item.startsAt, lastSubject: appointmentSubject(item) });
  }
  return [...people.values()];
}
