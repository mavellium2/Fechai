/**
 * Cada pessoa atendida num telefone, com o que o histórico diz dela. Junta o
 * cadastro (`Patient`) com quem só aparece pelo nome nas consultas. Puro.
 */
import { attendanceOf, situationOf } from "@/modules/scheduling/dimensions";
import { dayKeyInZone } from "@/modules/scheduling/time";
import type { ClinicorpEntry, ContactAppointment } from "./history";
import { nameKey, pendingQuotes } from "./value";

export type Procedure = { name: string; tooth: string | null; executed: boolean; valueCents: number | null };

export const PATIENT_RELATIONS = [
  { value: "titular", label: "Titular do número" },
  { value: "filho", label: "Filho" },
  { value: "filha", label: "Filha" },
  { value: "conjuge", label: "Cônjuge" },
  { value: "pai", label: "Pai" },
  { value: "mae", label: "Mãe" },
  { value: "outro", label: "Outro" },
];

type Person = {
  id: string; externalProvider: string; externalId: string; name: string; birthDate: string | null; sex: string | null; relation: string | null;
  email: string | null; howDidMeet: string | null; referredBy: string | null; cpfMasked: string | null; sameCpfAs: string | null;
};
type Fact = ClinicorpEntry & { patientExternalId?: string | null; professional?: string | null; procedures?: unknown };

export { nameKey };

export function patientCards(patients: Person[], records: Fact[], appointments: ContactAppointment[], now = new Date()) {
  type Group = { person: Person | null; name: string; records: Fact[]; appointments: ContactAppointment[] };
  const groups: Group[] = patients.map((person) => ({ person, name: person.name, records: [], appointments: [] }));
  const byName = (name: string) => {
    let group = groups.find((item) => nameKey(item.name) === nameKey(name));
    if (!group) groups.push(group = { person: null, name: name.trim(), records: [], appointments: [] });
    return group;
  };
  for (const record of records) {
    const own = record.patientExternalId ? groups.find((item) => item.person?.externalId === record.patientExternalId) : undefined;
    if (own) own.records.push(record);
    else if (record.patientName?.trim()) byName(record.patientName).records.push(record);
  }
  for (const item of appointments) {
    if (item.patientName?.trim() && situationOf(item) !== "canceled") byName(item.patientName).appointments.push(item);
  }

  return groups.map(({ person, name, records: own, appointments: booked }) => {
    const consultations = own.filter(({ kind }) => kind === "consulta");
    // A mesma consulta pode estar na agenda do Fechai e no Clinicorp: conta o dia.
    const days = (dates: Date[]) => [...new Map(dates.map((date) => [dayKeyInZone(date, "America/Sao_Paulo"), date])).values()].sort((a, b) => +a - +b);
    const visits = days([
      ...consultations.filter(({ status }) => status === "realizada").map(({ happenedAt }) => happenedAt),
      ...booked.filter((item) => attendanceOf(item) === "attended").map(({ startsAt }) => startsAt),
    ]);
    const misses = days([
      ...consultations.filter(({ status }) => status === "faltou").map(({ happenedAt }) => happenedAt),
      ...booked.filter((item) => attendanceOf(item) === "no_show").map(({ startsAt }) => startsAt),
    ]);
    const upcoming = [
      ...consultations.filter(({ status, happenedAt }) => status === "marcada" && happenedAt > now).map(({ happenedAt }) => happenedAt),
      ...booked.filter((item) => item.startsAt > now).map(({ startsAt }) => startsAt),
    ].sort((a, b) => +a - +b);
    const quotes = own.filter(({ kind }) => kind === "orcamento").sort((a, b) => +b.happenedAt - +a.happenedAt);
    const approved = quotes.filter(({ status }) => status === "aprovado");
    const [open] = pendingQuotes(quotes, now);
    const openQuote = open ? { at: open.happenedAt, title: open.title, valueCents: open.valueCents } : null;
    return {
      key: person?.id ?? `nome:${nameKey(name)}`,
      id: person?.id ?? null,
      source: person?.externalProvider ?? null,
      name,
      birthDate: person?.birthDate ?? null,
      sex: person?.sex ?? null,
      relation: person?.relation ?? null,
      email: person?.email ?? null,
      howDidMeet: person?.howDidMeet ?? null,
      referredBy: person?.referredBy ?? null,
      cpfMasked: person?.cpfMasked ?? null,
      sameCpfAs: person?.sameCpfAs ?? null,
      visits: visits.length,
      misses: misses.length,
      firstVisitAt: visits[0] ?? null,
      lastVisitAt: visits.at(-1) ?? null,
      nextVisitAt: upcoming[0] ?? null,
      openQuote,
      approvedCents: approved.reduce((total, record) => total + (record.valueCents ?? 0), 0),
      professionals: [...new Set(own.flatMap(({ professional }) => professional ?? []))],
      procedures: approved.flatMap((record) => (Array.isArray(record.procedures) ? (record.procedures as Procedure[]) : [])),
    };
  }).sort((a, b) => +(b.lastVisitAt ?? 0) - +(a.lastVisitAt ?? 0) || a.name.localeCompare(b.name, "pt-BR"));
}

export type PatientCard = ReturnType<typeof patientCards>[number];
