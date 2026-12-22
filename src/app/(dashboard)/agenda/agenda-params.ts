/** Chave do filtro de unidade que volta a mostrar todas as da pessoa. */
export const ALL_UNITS = "todas";

export type AgendaSearch = { ano?: string; mes?: string; dia?: string; google?: string; unidade?: string };
export type CalendarDay = { year: number; month: number; day: number };

const pad = (n: number) => String(n).padStart(2, "0");
export const dayKeyOf = ({ year, month, day }: CalendarDay) => `${year}-${pad(month)}-${pad(day)}`;

/** Parâmetros da URL são editáveis: qualquer coisa fora da faixa cai em hoje. */
export function parseAgendaDate({ ano, mes, dia }: AgendaSearch, today: CalendarDay) {
  const yearNum = Number(ano);
  const monthNum = Number(mes);
  const year = Number.isInteger(yearNum) && yearNum >= 1970 && yearNum <= 2999 ? yearNum : today.year;
  const month = Number.isInteger(monthNum) && monthNum >= 1 && monthNum <= 12 ? monthNum : today.month;

  const dayNum = Number(dia);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const selectedDay =
    Number.isInteger(dayNum) && dayNum >= 1 && dayNum <= daysInMonth
      ? dayNum
      : year === today.year && month === today.month
        ? today.day
        : null;

  return { year, month, selectedDay };
}

/** Os endereços da tela. Trocar de unidade mantém o mês e o dia abertos. */
export function agendaLinks({ year, month, selectedDay, unitParam }: {
  year: number; month: number; selectedDay: number | null; unitParam: string | null;
}) {
  const hrefFor = ({
    year: y = year,
    month: m = month,
    day,
  }: {
    year?: number;
    month?: number;
    day?: number | null;
  }) => {
    const p = new URLSearchParams({ ano: String(y), mes: String(m) });
    if (day) p.set("dia", String(day));
    if (unitParam) p.set("unidade", unitParam);
    return `/agenda?${p}`;
  };
  const unitHref = (key: string) => {
    const p = new URLSearchParams({ ano: String(year), mes: String(month) });
    if (selectedDay) p.set("dia", String(selectedDay));
    if (key !== ALL_UNITS) p.set("unidade", key);
    return `/agenda?${p}`;
  };

  return { hrefFor, unitHref };
}

/** "segunda-feira, 05 de janeiro", a partir da chave do dia. */
export function dayLabel(dayKey: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${dayKey}T12:00:00Z`));
}

export function agendaHint(clinicorpActive: boolean, icloudActive: boolean): string {
  if (!clinicorpActive && !icloudActive) {
    return "Os horários que seu agente marcou nas conversas, mais o que você marcar à mão.";
  }
  const external = clinicorpActive && icloudActive ? ", as consultas do Clinicorp e os eventos do iPhone"
    : clinicorpActive ? " e as consultas do Clinicorp" : " e os eventos do iPhone";
  return `Os horários que seu agente marcou nas conversas, o que você marcar à mão${external}.`;
}
