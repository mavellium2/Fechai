/**
 * Traduz o que o Clinicorp devolve para a ficha do agente. Só funções puras:
 * quem chama a API é `clinicorp.ts`. Nada de paciente, CPF ou e-mail sai daqui.
 */
export type ClinicorpClinic = {
  address: string | null;
  dentists: string[];
  /** Especialidades da tabela de preços; é o que vira "Serviços". */
  specialties: string[];
  hours: Record<string, { open: string; close: string }>;
};

type Row = Record<string, unknown>;
const rows = (data: unknown): Row[] => (Array.isArray(data) ? data.filter((r): r is Row => Boolean(r) && typeof r === "object") : []);
const text = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");
const unique = (values: string[], max = 40) => [...new Map(values.filter(Boolean).map((v) => [v.toLowerCase(), v])).values()].slice(0, max);

export function addressOf(businesses: unknown, businessId: string | null): string | null {
  const row = rows(businesses).find((r) => String(r.id ?? "") === businessId) ?? rows(businesses)[0];
  const address = row?.Address;
  if (typeof address === "string") return text(address) || null;
  if (!address || typeof address !== "object") return null;
  return Object.values(address as Row).map(text).filter(Boolean).join(", ") || null;
}

export const professionalNames = (data: unknown) => unique(rows(data).map((r) => text(r.name)));

/**
 * A documentação mostra uma lista, mas a API devolve um objeto com uma lista por
 * tabela de preço. Aceita os dois.
 */
export function specialtiesOf(procedures: unknown): string[] {
  const groups = Array.isArray(procedures) || !procedures || typeof procedures !== "object" ? [procedures] : Object.values(procedures);
  return unique(groups.flatMap(rows).map((r) => text(r.ProcedureExpertiseName)));
}

/** Reserva para quem não tem tabela de preço: o cadastro de especialidades. */
export const activeSpecialties = (data: unknown) => unique(rows(data).filter((r) => r.Active === "X").map((r) => text(r.Description)));

const TREATMENTS: [RegExp, string][] = [
  [/implant/i, "implante"],
  [/ortod/i, "ortodontia"],
  [/est[eé]tic|dent[ií]stica|lente|facet|clareamento/i, "estetica"],
  [/cl[ií]nic[oa] geral/i, "clinica_geral"],
  [/harmoniza/i, "harmonizacao"],
];

export const treatmentsOf = (specialties: string[]) =>
  TREATMENTS.filter(([pattern]) => specialties.some((s) => pattern.test(s))).map(([, value]) => value);

const WEEKDAY = ["dom", "seg", "ter", "qua", "qui", "sex", "sab"];
/** Menos que isto num dia da semana é encaixe isolado, não expediente. */
const MIN_APPOINTMENTS = 3;

const minutes = (value: unknown): number | null => {
  const match = /^(\d{1,2}):([0-5]\d)/.exec(text(value));
  const total = match ? Number(match[1]) * 60 + Number(match[2]) : -1;
  return total >= 0 && total < 24 * 60 ? total : null;
};
const clock = (total: number) => `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;

/**
 * A API não informa o horário de funcionamento: deduz das consultas marcadas,
 * ignorando as pontas (5%) para um encaixe fora de hora não esticar o dia.
 */
export function hoursFromAppointments(appointments: unknown): ClinicorpClinic["hours"] {
  const days = new Map<string, { starts: number[]; ends: number[] }>();
  for (const row of rows(appointments)) {
    if ((row.ItemType && row.ItemType !== "APPOINTMENT") || row.Canceled === "X" || row.Deleted === "X") continue;
    const date = /^\d{8}$/.test(String(row.AtomicDate ?? ""))
      ? String(row.AtomicDate).replace(/(\d{4})(\d{2})(\d{2})/, "$1-$2-$3")
      : text(row.date).slice(0, 10);
    const day = new Date(`${date}T12:00:00Z`).getUTCDay();
    const start = minutes(row.fromTime);
    const end = minutes(row.toTime);
    if (Number.isNaN(day) || start === null || end === null || end <= start) continue;
    const entry = days.get(WEEKDAY[day]!) ?? { starts: [], ends: [] };
    entry.starts.push(start);
    entry.ends.push(end);
    days.set(WEEKDAY[day]!, entry);
  }

  const hours: ClinicorpClinic["hours"] = {};
  for (const [day, { starts, ends }] of days) {
    if (starts.length < MIN_APPOINTMENTS) continue;
    starts.sort((a, b) => a - b);
    ends.sort((a, b) => a - b);
    const open = Math.floor(starts[Math.floor(starts.length * 0.05)]! / 30) * 30;
    const close = Math.min(Math.ceil(ends[Math.ceil(ends.length * 0.95) - 1]! / 30) * 30, 23 * 60 + 30);
    hours[day] = { open: clock(open), close: clock(close) };
  }
  return hours;
}
