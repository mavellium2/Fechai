import type { Prisma } from "@prisma/client";
import { partsInZone, zonedTimeToUtc } from "@/lib/time";

/**
 * Período das telas de custo (Disparos e Campanhas). Puro: sem banco, usado
 * também pelo seletor do navegador. Os dias seguem o horário de Brasília.
 */
export type CostPeriodKey =
  | "this_month"
  | "last_month"
  | "last_7"
  | "last_30"
  | "all"
  | "custom";

export const COST_PERIOD_OPTIONS: { key: CostPeriodKey; label: string }[] = [
  { key: "this_month", label: "Este mês" },
  { key: "last_month", label: "Mês passado" },
  { key: "last_7", label: "Últimos 7 dias" },
  { key: "last_30", label: "Últimos 30 dias" },
  { key: "all", label: "Todo o período" },
  { key: "custom", label: "Datas livres" },
];

export const DEFAULT_COST_PERIOD: CostPeriodKey = "this_month";
const ZONE = "America/Sao_Paulo";

export type CostPeriod = {
  key: CostPeriodKey;
  label: string;
  /** Início inclusivo (UTC); null = sem limite. */
  from: Date | null;
  /** Fim exclusivo (UTC); null = sem limite. */
  toExcl: Date | null;
};

type Day = { year: number; month: number; day: number };

const labelOf = (key: CostPeriodKey) =>
  COST_PERIOD_OPTIONS.find((option) => option.key === key)!.label;

const startOf = ({ year, month, day }: Day) =>
  zonedTimeToUtc(year, month, day, 0, 0, ZONE);

/** Soma `days` a um dia do calendário, sem passar por fuso. */
function shiftDay({ year, month, day }: Day, days: number): Day {
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

/** `YYYY-MM-DD` que existe no calendário; senão null. */
function parseDay(value?: string): Day | null {
  const m = value && /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const parsed = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  const back = shiftDay(parsed, 0);
  return back.year === parsed.year && back.month === parsed.month && back.day === parsed.day
    ? parsed
    : null;
}

const br = ({ year, month, day }: Day) =>
  `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}/${year}`;

function build(key: CostPeriodKey, from: Day | null, toExclDay: Day | null, label = labelOf(key)): CostPeriod {
  return {
    key,
    label,
    from: from ? startOf(from) : null,
    toExcl: toExclDay ? startOf(toExclDay) : null,
  };
}

export function resolveCostPeriod(
  params: { periodo?: string; de?: string; ate?: string } = {},
  now = new Date(),
): CostPeriod {
  const today = partsInZone(now, ZONE);
  const thisMonth: Day = { year: today.year, month: today.month, day: 1 };
  const nextMonth = shiftDay({ ...thisMonth, day: 32 }, 0);
  const firstOfNext: Day = { year: nextMonth.year, month: nextMonth.month, day: 1 };
  const tomorrow = shiftDay(today, 1);

  switch (params.periodo) {
    case "last_month": {
      const prev = shiftDay(thisMonth, -1);
      return build("last_month", { year: prev.year, month: prev.month, day: 1 }, thisMonth);
    }
    case "last_7":
      return build("last_7", shiftDay(today, -6), tomorrow);
    case "last_30":
      return build("last_30", shiftDay(today, -29), tomorrow);
    case "all":
      return build("all", null, null);
    case "custom": {
      const from = parseDay(params.de);
      const to = parseDay(params.ate);
      if (from && to && startOf(from) <= startOf(to)) {
        return build("custom", from, shiftDay(to, 1), `${br(from)} a ${br(to)}`);
      }
      break;
    }
  }
  return build("this_month", thisMonth, firstOfNext);
}

/**
 * Filtro de disparos pela data que conta: o horário agendado; sem agendamento,
 * o da confirmação; rascunho (e o que nunca foi confirmado) usa a criação.
 */
export function broadcastPeriodWhere(
  period: Pick<CostPeriod, "from" | "toExcl">,
): Prisma.BroadcastCampaignWhereInput {
  if (!period.from && !period.toExcl) return {};
  const range = {
    ...(period.from ? { gte: period.from } : {}),
    ...(period.toExcl ? { lt: period.toExcl } : {}),
  };
  const sent = { status: { not: "draft" } };
  return {
    OR: [
      { status: "draft", createdAt: range },
      { ...sent, scheduledAt: range },
      { ...sent, scheduledAt: null, confirmedAt: range },
      { ...sent, scheduledAt: null, confirmedAt: null, createdAt: range },
    ],
  };
}
