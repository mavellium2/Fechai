/**
 * O que a recepção precisa saber ao abrir um contato: última e próxima consulta,
 * orçamento e os sinais do que pede atenção. Puro: quem lê o banco é `profile.ts`.
 */
import { dayKeyInZone } from "@/modules/scheduling/time";
import { attendanceOf, situationOf } from "@/modules/scheduling/dimensions";
import { dateLabel, displayName, formatBRL } from "@/lib/format";
import { pendingQuotes } from "./value";
import { appointmentSubject, type ClinicorpEntry, type ContactAppointment } from "./history";

/** Sem consulta por este prazo, e sem nada marcado, vale procurar a pessoa. */
export const AWAY_AFTER_DAYS = 180;
/** Primeira consulta há menos que isto: paciente novo. */
const NEW_FOR_DAYS = 90;
/** Orçamento aberto há mais que isto vira sinal forte. */
const STALE_QUOTE_DAYS = 30;
/** Total aprovado que marca alto valor (perto dos 25% maiores da primeira clínica). */
const HIGH_VALUE_CENTS = 500_000;
const MANY_MISSES = 3;
const DAY = 86_400_000;

type Visit = { at: Date; subject: string; who?: string | null };
type Quote = { at: Date; title: string; valueCents: number | null; who?: string | null };
export type Mood = { key: "soon" | "away" | "missed" | "money" | "new"; level: "good" | "warn" | "bad"; title: string; detail: string };
/** Qual aviso vai para o destaque do topo, do mais urgente ao menos. */
export const WARNING_PRIORITY: Mood["key"][] = ["soon", "money", "missed", "away", "new"];

export function contactOverview({ records, appointments, lastVisitAt, patient, now }: {
  records: ClinicorpEntry[]; appointments: ContactAppointment[]; lastVisitAt: Date | null; patient: boolean; now: Date;
}) {
  const consultations = records.filter(({ kind }) => kind === "consulta");
  const live = appointments.filter((item) => situationOf(item) !== "canceled");
  const fromRecord = (item: ClinicorpEntry): Visit => ({ at: item.happenedAt, subject: item.title, who: item.patientName });
  const fromAppointment = (item: ContactAppointment): Visit => ({ at: item.startsAt, subject: appointmentSubject(item), who: item.patientName });
  const newest = (list: Visit[]) => [...list].sort((a, b) => +b.at - +a.at)[0] ?? null;

  const visits = [
    ...consultations.filter(({ status }) => status === "realizada").map(fromRecord),
    ...live.filter((item) => attendanceOf(item) === "attended").map(fromAppointment),
  ];
  const lastVisit = newest(visits) ?? (lastVisitAt ? { at: lastVisitAt, subject: "" } : null);
  const nextVisit = [
    ...consultations.filter(({ status, happenedAt }) => status === "marcada" && happenedAt > now).map(fromRecord),
    ...live.filter((item) => item.startsAt > now).map(fromAppointment),
  ].sort((a, b) => +a.at - +b.at)[0] ?? null;
  const misses = [
    ...consultations.filter(({ status }) => status === "faltou").map(fromRecord),
    ...live.filter((item) => attendanceOf(item) === "no_show").map(fromAppointment),
  ];
  const missed = newest(misses);

  const quotes = records.filter(({ kind }) => kind === "orcamento").sort((a, b) => +b.happenedAt - +a.happenedAt);
  const quote = (item?: ClinicorpEntry): Quote | null => item ? { at: item.happenedAt, title: item.title, valueCents: item.valueCents, who: item.patientName } : null;
  const approvedQuote = quote(quotes.find(({ status }) => status === "aprovado"));
  const openQuote = quote(pendingQuotes(quotes, now)[0]);

  return { lastVisit, nextVisit, openQuote, approvedQuote, moods: moodsOf() };

  function named(subject: string, who?: string | null) {
    return who?.trim() ? `${subject} · ${displayName(who.trim())}` : subject;
  }

  function moodsOf(): Mood[] {
    const moods: Mood[] = [];
    const daysSince = (date: Date) => Math.floor((now.getTime() - date.getTime()) / DAY);
    if (patient && !nextVisit) {
      if (!lastVisit) moods.push({ key: "away", level: "warn", title: "Sem consulta", detail: "Nenhuma consulta registrada e nada marcado." });
      else if (daysSince(lastVisit.at) > AWAY_AFTER_DAYS) {
        moods.push({ key: "away", level: daysSince(lastVisit.at) > 365 ? "bad" : "warn", title: "Sumido",
          detail: `${Math.floor(daysSince(lastVisit.at) / 30)} meses sem consulta e nada marcado.${approvedQuote ? " Confirme se o tratamento terminou." : ""}` });
      }
    }
    const unresolved = !nextVisit && missed && (!lastVisit || missed.at > lastVisit.at);
    if (misses.length >= MANY_MISSES) moods.push({ key: "missed", level: "bad", title: "Costuma faltar", detail: `Faltou ${misses.length} vezes.` });
    else if (unresolved) moods.push({ key: "missed", level: "warn", title: "Faltou na última", detail: `Falta em ${dateLabel(missed.at)}, sem remarcar.` });
    const approved = quotes.filter(({ status }) => status === "aprovado").reduce((total, item) => total + (item.valueCents ?? 0), 0);
    if (openQuote) {
      const value = openQuote.valueCents === null ? "Orçamento" : formatBRL(openQuote.valueCents);
      moods.push({ key: "money", level: daysSince(openQuote.at) > STALE_QUOTE_DAYS ? "bad" : "warn", title: "Orçamento parado",
        detail: `${value} sem resposta há ${daysSince(openQuote.at)} dias · ${named(openQuote.title, openQuote.who)}, de ${dateLabel(openQuote.at)}.` });
    } else if (approved >= HIGH_VALUE_CENTS) {
      moods.push({ key: "money", level: "good", title: "Alto valor", detail: `${formatBRL(approved)} em orçamentos aprovados.` });
    }
    const first = visits.sort((a, b) => +a.at - +b.at)[0];
    if (first && daysSince(first.at) <= NEW_FOR_DAYS) {
      moods.push({ key: "new", level: "good", title: "Paciente novo", detail: `Primeira consulta em ${dateLabel(first.at)}.` });
    }
    // Consulta chegando vem antes de tudo: é o que a recepção precisa agora.
    const day = (date: Date) => dayKeyInZone(date, "America/Sao_Paulo");
    const soon = !nextVisit ? null : day(nextVisit.at) === day(now) ? "hoje" : day(nextVisit.at) === day(new Date(now.getTime() + DAY)) ? "amanhã" : null;
    if (soon) moods.push({ key: "soon", level: "good", title: `Consulta ${soon}`, detail: named(nextVisit!.subject, nextVisit!.who) });
    return moods.sort((a, b) => WARNING_PRIORITY.indexOf(a.key) - WARNING_PRIORITY.indexOf(b.key));
  }
}
