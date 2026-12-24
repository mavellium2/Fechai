import { describe, expect, it } from "vitest";
import {
  broadcastPeriodWhere,
  COST_PERIOD_OPTIONS,
  resolveCostPeriod,
} from "@/modules/broadcasts/cost-period";

const iso = (d: Date | null) => d?.toISOString() ?? null;
// 24/12/2026 12:00 em Brasília.
const NOW = new Date("2026-12-24T15:00:00Z");

describe("resolveCostPeriod", () => {
  it("oferece as seis opções, com Este mês primeiro", () => {
    expect(COST_PERIOD_OPTIONS.map((o) => o.label)).toEqual([
      "Este mês", "Mês passado", "Últimos 7 dias", "Últimos 30 dias", "Todo o período", "Datas livres",
    ]);
  });

  it("padrão é este mês, de 00:00 de Brasília ao início do mês seguinte", () => {
    for (const params of [{}, { periodo: "bobagem" }]) {
      const p = resolveCostPeriod(params, NOW);
      expect(p.key).toBe("this_month");
      expect(iso(p.from)).toBe("2026-12-01T03:00:00.000Z");
      expect(iso(p.toExcl)).toBe("2027-01-01T03:00:00.000Z");
    }
  });

  it("mês passado cruza o ano em janeiro", () => {
    const p = resolveCostPeriod({ periodo: "last_month" }, new Date("2027-01-10T12:00:00Z"));
    expect(iso(p.from)).toBe("2026-12-01T03:00:00.000Z");
    expect(iso(p.toExcl)).toBe("2027-01-01T03:00:00.000Z");
  });

  it("últimos 7 e 30 dias incluem hoje", () => {
    const week = resolveCostPeriod({ periodo: "last_7" }, NOW);
    expect(iso(week.from)).toBe("2026-12-18T03:00:00.000Z");
    expect(iso(week.toExcl)).toBe("2026-12-25T03:00:00.000Z");
    const month = resolveCostPeriod({ periodo: "last_30" }, NOW);
    expect(iso(month.from)).toBe("2026-11-25T03:00:00.000Z");
    expect(iso(month.toExcl)).toBe("2026-12-25T03:00:00.000Z");
  });

  it("todo o período não tem limite", () => {
    const p = resolveCostPeriod({ periodo: "all" }, NOW);
    expect(p).toMatchObject({ key: "all", from: null, toExcl: null });
  });

  it("datas livres: o último dia é inclusivo", () => {
    const p = resolveCostPeriod({ periodo: "custom", de: "2026-12-05", ate: "2026-12-10" }, NOW);
    expect(p.key).toBe("custom");
    expect(p.label).toBe("05/12/2026 a 10/12/2026");
    expect(iso(p.from)).toBe("2026-12-05T03:00:00.000Z");
    expect(iso(p.toExcl)).toBe("2026-12-11T03:00:00.000Z");
  });

  it.each([
    [{ periodo: "custom" }],
    [{ periodo: "custom", de: "2026-12-05" }],
    [{ periodo: "custom", de: "2026-12-10", ate: "2026-12-05" }],
    [{ periodo: "custom", de: "2026-02-31", ate: "2026-03-05" }],
    [{ periodo: "custom", de: "abc", ate: "2026-12-05" }],
  ])("datas livres inválidas voltam ao padrão: %j", (params) => {
    expect(resolveCostPeriod(params, NOW).key).toBe("this_month");
  });

  it("a fronteira é a meia-noite de Brasília, não a do UTC", () => {
    // 31/12 23:30 em Brasília ainda é dezembro (já é 01/01 em UTC).
    const before = resolveCostPeriod({}, new Date("2027-01-01T02:30:00Z"));
    expect(iso(before.from)).toBe("2026-12-01T03:00:00.000Z");
    // 01/01 00:00 em Brasília vira janeiro.
    const after = resolveCostPeriod({}, new Date("2027-01-01T03:00:00Z"));
    expect(iso(after.from)).toBe("2027-01-01T03:00:00.000Z");
    expect(iso(after.toExcl)).toBe("2027-02-01T03:00:00.000Z");
  });
});

describe("broadcastPeriodWhere", () => {
  const where = (key: string) => broadcastPeriodWhere(resolveCostPeriod({ periodo: key }, NOW));
  const jan = resolveCostPeriod(
    { periodo: "custom", de: "2027-01-01", ate: "2027-01-31" },
    NOW,
  );

  it("todo o período não filtra", () => {
    expect(where("all")).toEqual({});
  });

  it("a data que conta é o agendamento, depois a confirmação, e a criação do rascunho", () => {
    const range = { gte: jan.from, lt: jan.toExcl };
    expect(broadcastPeriodWhere(jan)).toEqual({
      OR: [
        { status: "draft", createdAt: range },
        { status: { not: "draft" }, scheduledAt: range },
        { status: { not: "draft" }, scheduledAt: null, confirmedAt: range },
        { status: { not: "draft" }, scheduledAt: null, confirmedAt: null, createdAt: range },
      ],
    });
  });

  it("criado em dezembro e agendado para janeiro só entra em janeiro", () => {
    const clause = (period: ReturnType<typeof resolveCostPeriod>) => {
      const [, scheduled] = (broadcastPeriodWhere(period).OR as { scheduledAt?: { gte: Date; lt: Date } }[]);
      return scheduled.scheduledAt!;
    };
    const at = new Date("2027-01-15T12:00:00Z");
    const inRange = (r: { gte: Date; lt: Date }) => at >= r.gte && at < r.lt;
    expect(inRange(clause(jan))).toBe(true);
    expect(inRange(clause(resolveCostPeriod({ periodo: "this_month" }, NOW)))).toBe(false);
  });

  it("rascunho usa a data de criação", () => {
    const [draft] = broadcastPeriodWhere(jan).OR as { status: string; createdAt: unknown }[];
    expect(draft).toMatchObject({ status: "draft" });
    expect(draft.createdAt).toEqual({ gte: jan.from, lt: jan.toExcl });
  });
});
