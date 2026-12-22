/**
 * Junta aniversariantes, agenda e orçamentos do Clinicorp numa pessoa por
 * telefone. Só regra, sem rede nem banco.
 *
 * É paciente quem compareceu a uma consulta ou aprovou um orçamento. Só estar no
 * cadastro não prova nada: vira contato "sem histórico".
 */
import { isPastDate } from "@/lib/calendar-date";
import { normalizeCrmPhone } from "@/modules/crm/manual-leads";
import { canonicalPhone } from "@/modules/whatsapp/blocklist";
import { CLINICORP_UNNAMED_PATIENT, type ClinicorpAgendaItem } from "./clinicorp";
import type { Procedure } from "@/modules/contacts/patients";

export type PersonRecord = {
  kind: "consulta" | "orcamento";
  externalId: string;
  happenedAt: Date;
  title: string;
  patientName: string | null;
  status: string;
  valueCents: number | null;
  patientExternalId?: string;
  professional?: string;
  procedures?: Procedure[];
};

/** Uma pessoa vista numa consulta ou num orçamento. */
export type SeenPatient = { externalId: string; name: string; howDidMeet?: string; referredBy?: string };

export type Person = {
  phone: string;
  name: string | null;
  patientAt: Date | null;
  lastVisitAt: Date | null;
  records: PersonRecord[];
  /** Nascimento por nome: um telefone pode ser de uma família. */
  births?: Birth[];
  patients?: SeenPatient[];
};

export type Birth = { name: string; date: string };

type Row = Record<string, unknown>;

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim().slice(0, 120) : null);

const ESTIMATE_STATUS: Record<string, string> = { APPROVED: "aprovado", REJECTED: "recusado" };

function dateOf(value: unknown): Date | null {
  const date = typeof value === "string" || typeof value === "number" ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

function procedureTitle(list: unknown): string {
  const names = (Array.isArray(list) ? (list as Row[]) : []).flatMap((item) => text(item?.OperationDescription) ?? []);
  const unique = [...new Set(names)];
  return unique.length ? `${unique.slice(0, 3).join(", ")}${unique.length > 3 ? ` e mais ${unique.length - 3}` : ""}` : "Orçamento";
}

/** "Como conheceu" em texto livre, nas opções do Fechai. Sem correspondência, não adivinha. */
export function originFrom(howDidMeet: string): "instagram" | "facebook" | "google" | "referral" | "site" | "walk_in" | null {
  const value = nameKey(howDidMeet);
  if (/insta/.test(value)) return "instagram";
  if (/face/.test(value)) return "facebook";
  if (/google/.test(value)) return "google";
  if (/indica|amig|famil|parente/.test(value)) return "referral";
  if (/site/.test(value)) return "site";
  if (/fachada|passou|frente|placa/.test(value)) return "walk_in";
  return null;
}

export function birthOf(row: Row): Birth | null {
  const name = text(row.Name);
  const date = typeof row.BirthDate === "string" ? row.BirthDate.slice(0, 10) : "";
  return name && isPastDate(date) ? { name, date } : null;
}

const nameKey = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** A data de quem tem o mesmo nome do contato; de outra pessoa da casa não serve. */
export const birthDateFor = (contactName: string | null, births: Birth[] = []) =>
  (contactName && births.find(({ name }) => nameKey(name) === nameKey(contactName))?.date) || null;

export type PatientRow = { externalId: string; name: string; phone: string; birthDate: string | null; email: string | null };

/** Uma linha do cadastro do Clinicorp como pessoa; sem código, nome ou telefone não serve. */
export function patientOf(row: Row): PatientRow | null {
  const id = row.PatientId;
  const name = text(row.Name);
  const raw = row.MobilePhone;
  const phone = typeof raw === "string" || typeof raw === "number" ? normalizeCrmPhone(String(raw)) : null;
  if ((typeof id !== "number" && typeof id !== "string") || !String(id) || !name || !phone) return null;
  const email = text(row.Email);
  return { externalId: String(id), name, phone, birthDate: birthOf(row)?.date ?? null, email: email?.includes("@") ? email.toLowerCase() : null };
}

const cents = (value: unknown) =>
  typeof value === "number" && value >= 0 && value <= 20_000_000 ? Math.round(value * 100) : null;

function proceduresOf(list: unknown): Procedure[] {
  return (Array.isArray(list) ? (list as Row[]) : []).flatMap((item) => {
    const name = text(item?.OperationDescription);
    if (!name) return [];
    const tooth = typeof item.Tooth === "number" ? String(item.Tooth) : text(item.Tooth);
    return [{ name, tooth, executed: item.Executed === "X" || item.Executed === true, valueCents: cents(item.FinalAmount ?? item.Amount) }];
  });
}

function sawPatient(person: Person, seen: SeenPatient) {
  const known = (person.patients ??= []).find(({ externalId }) => externalId === seen.externalId);
  if (!known) person.patients.push(seen);
  else Object.assign(known, { howDidMeet: known.howDidMeet ?? seen.howDidMeet, referredBy: known.referredBy ?? seen.referredBy });
}

export type AttendanceRules = { completedStatusTypes: string[]; noShowStatusTypes: string[] };

function visitStatus(item: ClinicorpAgendaItem, now: Date, rules?: AttendanceRules) {
  if (item.canceled) return "cancelada";
  const type = item.statusType;
  if (type === "MISSED") return "faltou";
  if (item.startsAt > now) return "marcada";
  if (!type || item.statusUnchecked || type.toUpperCase() === "CONFIRMED") return "não verificada";
  if (rules?.noShowStatusTypes.includes(type)) return "faltou";
  return rules?.completedStatusTypes.includes(type) ? "realizada" : "não verificada";
}

export function summarizeRecords(person: Person, records: PersonRecord[]): Person {
  let patientAt: Date | null = null;
  let lastVisitAt: Date | null = null;
  for (const { status, happenedAt } of records) {
    if (status !== "realizada" && status !== "aprovado") continue;
    if (!patientAt || happenedAt < patientAt) patientAt = happenedAt;
    if (status === "realizada" && (!lastVisitAt || happenedAt > lastVisitAt)) lastVisitAt = happenedAt;
  }
  const result = { ...person, records, patientAt, lastVisitAt };
  if (records.length !== person.records.length) {
    const ids = new Set(records.map(item => item.patientExternalId));
    result.patients = person.patients?.filter(patient => ids.has(patient.externalId));
    result.name = records.find(item => item.patientName)?.patientName ?? null;
  }
  return result;
}

export function mergePeople(
  input: { registered: Row[]; agenda: ClinicorpAgendaItem[]; estimates: Row[] },
  now = new Date(),
  rulesFor?: (date: Date) => AttendanceRules | undefined,
): Person[] {
  const people = new Map<string, Person>();
  const at = (rawPhone: unknown, name: string | null): Person | null => {
    const phone = typeof rawPhone === "string" || typeof rawPhone === "number" ? normalizeCrmPhone(String(rawPhone)) : null;
    if (!phone) return null;
    const key = canonicalPhone(phone);
    const person = people.get(key) ?? { phone, name: null, patientAt: null, lastVisitAt: null, records: [] };
    person.name ??= name;
    people.set(key, person);
    return person;
  };

  for (const row of input.registered) {
    const person = at(row.MobilePhone, text(row.Name));
    if (!person) continue;
    const birth = birthOf(row);
    if (birth) (person.births ??= []).push(birth);
  }

  for (const item of input.agenda) {
    const name = item.patientName === CLINICORP_UNNAMED_PATIENT ? null : text(item.patientName);
    const person = at(item.phone, name);
    if (!person) continue;
    const status = visitStatus(item, now, rulesFor?.(item.startsAt));
    person.records.push({
      kind: "consulta", externalId: item.id, happenedAt: item.startsAt, title: item.category ?? "Consulta",
      patientName: name, status, valueCents: null,
      ...(item.patientId && { patientExternalId: item.patientId }),
      ...(item.professional && { professional: item.professional }),
    });
    if (item.patientId && name) {
      sawPatient(person, { externalId: item.patientId, name, ...(item.howDidMeet && { howDidMeet: item.howDidMeet }), ...(item.referredBy && { referredBy: item.referredBy }) });
    }
  }

  for (const row of input.estimates) {
    const name = text(row.PatientName);
    const person = at(row.PatientMobilePhone, name);
    const happenedAt = dateOf(row.ApprovedDate) ?? dateOf(row.Date) ?? dateOf(row.CreateDate);
    const externalId = row.id ?? row.TreatmentId;
    if (!person || !happenedAt || externalId == null) continue;
    const status = ESTIMATE_STATUS[String(row.Status)] ?? "aberto";
    const amount = typeof row.Amount === "number" && row.Amount >= 0 ? Math.round(row.Amount * 100) : null;
    person.records.push({
      kind: "orcamento", externalId: String(externalId), happenedAt, title: procedureTitle(row.ProcedureList),
      patientName: name, status, valueCents: amount != null && amount <= 2_000_000_000 ? amount : null,
      ...(row.PatientId != null && { patientExternalId: String(row.PatientId) }),
      ...(text(row.ProfessionalName) && { professional: text(row.ProfessionalName)! }),
      ...(proceduresOf(row.ProcedureList).length && { procedures: proceduresOf(row.ProcedureList) }),
    });
    if (row.PatientId != null && name) sawPatient(person, { externalId: String(row.PatientId), name });
  }

  return [...people.values()].map(person => summarizeRecords(person, person.records));
}
