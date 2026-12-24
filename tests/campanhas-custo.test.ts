import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Custo dos disparos na tela Campanhas (SDD custo-de-disparos, etapa 3):
 * quem aparece no período, total da campanha × gasto do período, arquivadas no
 * total, valor digitado à mão em campanha antiga e isolamento por conta.
 * O banco é de mentira; a conta de preço é a de `broadcasts/cost.ts` (mockada).
 */

const mocks = vi.hoisted(() => ({
  broadcastFindMany: vi.fn(),
  campaignFindMany: vi.fn(),
  loadCosts: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { broadcastCampaign: { findMany: mocks.broadcastFindMany }, campaign: { findMany: mocks.campaignFindMany } },
}));
vi.mock("@/modules/broadcasts/cost", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/broadcasts/cost")>()),
  loadBroadcastCosts: mocks.loadCosts,
}));

import { broadcastPeriodWhere, resolveCostPeriod } from "@/modules/broadcasts/cost-period";
import type { BroadcastCost } from "@/modules/broadcasts/cost";
import { loadCampaignCostSummary, loadCampaignCosts } from "@/modules/campaigns/cost";
import { campaignPeriodWhere, listCampaigns } from "@/modules/campaigns/queries";
import { broadcastCostOf } from "@/modules/campaigns/results";

const NOW = new Date("2026-12-24T15:00:00Z");
const day = (iso: string) => new Date(`${iso}T12:00:00-03:00`);
const cost = (id: string, cents: number, extra: Partial<BroadcastCost> = {}): BroadcastCost => ({
  campaignId: id,
  costCents: cents,
  testCents: 0,
  sent: 10,
  delivered: 10,
  uncosted: 0,
  tests: 0,
  ...extra,
});

/** Avaliador mínimo do `where` do Prisma (só os operadores usados aqui). */
function matches(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, rule]) => {
    if (key === "AND") return (rule as Record<string, unknown>[]).every((w) => matches(row, w));
    if (key === "OR") return (rule as Record<string, unknown>[]).some((w) => matches(row, w));
    if (key === "broadcasts") {
      const some = (rule as { some: Record<string, unknown> }).some;
      return ((row.broadcasts as Record<string, unknown>[]) ?? []).some((b) => matches(b, some));
    }
    const value = row[key] ?? null;
    if (rule === null || typeof rule !== "object" || rule instanceof Date) return value === rule;
    return Object.entries(rule as Record<string, unknown>).every(([op, arg]) => {
      if (op === "not") return arg === null ? value !== null : value !== arg && !(typeof arg === "object" && matches({ v: value }, { v: arg }));
      if (value === null) return false;
      const v = (value as Date).getTime?.() ?? (value as number);
      const a = (arg as Date).getTime?.() ?? (arg as number);
      return op === "lt" ? v < a : op === "lte" ? v <= a : op === "gte" ? v >= a : op === "gt" ? v > a : true;
    });
  });
}

const thisMonth = resolveCostPeriod({}, NOW);
const base = { activatedAt: new Date("2026-11-01"), startsAt: null, endsAt: null, createdAt: day("2026-10-01"), broadcasts: [] as Record<string, unknown>[] };
const appears = (row: Record<string, unknown>, period = thisMonth) =>
  matches({ ...base, ...row }, campaignPeriodWhere("t1", period)!);

beforeEach(() => vi.clearAllMocks());

describe("quem aparece no período", () => {
  it("'Este mês' é o padrão e 'Todo o período' não filtra nada", () => {
    expect(thisMonth.key).toBe("this_month");
    expect(campaignPeriodWhere("t1", resolveCostPeriod({ periodo: "all" }, NOW))).toBeNull();
  });

  it("rascunho sem data aparece logo após ser criado, e some do mês seguinte", () => {
    const draft = { activatedAt: null, startsAt: null, createdAt: NOW };
    expect(appears(draft)).toBe(true);
    expect(appears({ ...draft, createdAt: day("2026-11-10") })).toBe(false);
  });

  it("campanha cujas datas cruzam o período aparece; a que acabou antes ou começa depois, não", () => {
    expect(appears({ startsAt: day("2026-11-20"), endsAt: day("2026-12-02") })).toBe(true);
    expect(appears({ startsAt: day("2026-12-20"), endsAt: null })).toBe(true);
    expect(appears({ startsAt: day("2026-10-01"), endsAt: day("2026-11-30") })).toBe(false);
    expect(appears({ startsAt: day("2027-01-05"), endsAt: null })).toBe(false);
  });

  it("campanha com disparo no período aparece mesmo sem datas que cruzem", () => {
    const old = { startsAt: day("2026-01-01"), endsAt: day("2026-02-01") };
    expect(appears(old)).toBe(false);
    expect(appears({ ...old, broadcasts: [{ tenantId: "t1", status: "queued", scheduledAt: null, confirmedAt: day("2026-12-10"), createdAt: day("2026-11-01") }] })).toBe(true);
    // Disparo agendado para janeiro, criado em dezembro: conta em janeiro.
    const scheduled = { tenantId: "t1", status: "queued", scheduledAt: day("2027-01-10"), confirmedAt: day("2026-12-10"), createdAt: day("2026-12-10") };
    expect(appears({ ...old, broadcasts: [scheduled] })).toBe(false);
    expect(appears({ ...old, broadcasts: [scheduled] }, resolveCostPeriod({ periodo: "custom", de: "2027-01-01", ate: "2027-01-31" }, NOW))).toBe(true);
  });

  it("o disparo de outra conta não faz a campanha aparecer", () => {
    const other = { tenantId: "t2", status: "queued", scheduledAt: null, confirmedAt: day("2026-12-10"), createdAt: day("2026-12-10") };
    expect(appears({ startsAt: day("2026-01-01"), endsAt: day("2026-02-01"), broadcasts: [other] })).toBe(false);
  });

  it("listCampaigns leva o tenantId e o período; sem período segue como antes", async () => {
    mocks.campaignFindMany.mockResolvedValue([]);
    await listCampaigns("t1", { now: NOW, period: thisMonth });
    const where = mocks.campaignFindMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ tenantId: "t1", archivedAt: null });
    expect(where.AND).toHaveLength(1);
    await listCampaigns("t1", { now: NOW });
    expect(mocks.campaignFindMany.mock.calls[1][0].where).toEqual({ tenantId: "t1", archivedAt: null });
  });
});

describe("custo por campanha", () => {
  it("campanha com disparos em dois meses: total dela e gasto do mês escolhido", async () => {
    mocks.broadcastFindMany.mockImplementation(async ({ where }: { where: { AND?: unknown[] } }) =>
      where.AND ? [{ id: "b-dez" }] : [{ id: "b-nov", campaignId: "c1" }, { id: "b-dez", campaignId: "c1" }],
    );
    mocks.loadCosts.mockResolvedValue(new Map([["b-nov", cost("b-nov", 4000)], ["b-dez", cost("b-dez", 1287)]]));
    const result = await loadCampaignCosts("t1", ["c1", "c2"], thisMonth);
    expect(result.get("c1")).toMatchObject({ totalCents: 5287, periodCents: 1287, broadcasts: 2 });
    // Campanha sem disparo: zero, e a tela mostra traço.
    expect(result.get("c2")).toMatchObject({ totalCents: 0, periodCents: 0, broadcasts: 0 });
  });

  it("o custo da campanha é a soma dos disparos já arredondados, o mesmo valor da lista de Disparos", async () => {
    const list = new Map([["b1", cost("b1", 4)], ["b2", cost("b2", 4)], ["b3", cost("b3", 4)]]);
    mocks.broadcastFindMany.mockResolvedValue([...list.keys()].map((id) => ({ id, campaignId: "c1" })));
    mocks.loadCosts.mockResolvedValue(list);
    const result = await loadCampaignCosts("t1", ["c1"], resolveCostPeriod({ periodo: "all" }, NOW));
    expect(result.get("c1")!.totalCents).toBe(12);
    expect(result.get("c1")!.periodCents).toBe(12);
    // A conta do detalhe (results.ts) é a mesma soma.
    expect(broadcastCostOf(list, 3, 30, null)).toMatchObject({ cents: 12, source: "recorded" });
  });

  it("toda consulta leva o tenantId, e as ids pedidas", async () => {
    mocks.broadcastFindMany.mockResolvedValue([]);
    mocks.loadCosts.mockResolvedValue(new Map());
    await loadCampaignCosts("t1", ["c1"], thisMonth);
    expect(mocks.loadCosts).toHaveBeenCalledWith("t1", expect.objectContaining({ tenantId: "t1", campaignId: { in: ["c1"] } }));
    for (const [args] of mocks.broadcastFindMany.mock.calls) expect(JSON.stringify(args.where)).toContain('"tenantId":"t1"');
  });

  it("sem campanhas, não consulta nada", async () => {
    expect((await loadCampaignCosts("t1", [], thisMonth)).size).toBe(0);
    expect(mocks.loadCosts).not.toHaveBeenCalled();
  });
});

describe("total do topo", () => {
  it("aba 'Todas': o gasto das arquivadas entra no total e aparece à parte", async () => {
    mocks.loadCosts.mockImplementation(async (_t: string, where: { AND: { campaign: { is: { archivedAt: unknown } } }[] }) =>
      "not" in (where.AND[0].campaign.is.archivedAt as object | null ?? {})
        ? new Map([["a", cost("a", 2500)]])
        : new Map([["b", cost("b", 1000)], ["c", cost("c", 500, { uncosted: 3 })]]),
    );
    const summary = await loadCampaignCostSummary("t1", { status: "all", period: thisMonth, now: NOW });
    expect(summary).toEqual({ totalCents: 4000, archivedCents: 2500, withoutCost: 1 });
    for (const [tenant, where] of mocks.loadCosts.mock.calls) {
      expect(tenant).toBe("t1");
      expect(JSON.stringify(where)).toContain('"tenantId":"t1"');
      expect(JSON.stringify(where)).toContain(JSON.stringify(broadcastPeriodWhere(thisMonth)).slice(0, 40));
    }
  });

  it("nas outras abas soma só a própria situação, sem linha de arquivadas", async () => {
    mocks.loadCosts.mockResolvedValue(new Map([["b", cost("b", 700)]]));
    const summary = await loadCampaignCostSummary("t1", { status: "active", period: thisMonth, now: NOW });
    expect(summary).toEqual({ totalCents: 700, archivedCents: 0, withoutCost: 0 });
    expect(mocks.loadCosts).toHaveBeenCalledTimes(1);
  });
});

describe("custo digitado à mão (campanha antiga)", () => {
  const empty = new Map<string, BroadcastCost>();
  it("sem custo gravado e com valor por mensagem: mantém enviadas × valor, marcado como manual", () => {
    expect(broadcastCostOf(empty, 1, 100, 35)).toEqual({ cents: 3500, source: "manual", withoutCost: 0 });
    const pending = new Map([["b", cost("b", 0, { delivered: 5, uncosted: 5 })]]);
    expect(broadcastCostOf(pending, 1, 100, 35)).toMatchObject({ cents: 3500, source: "manual", withoutCost: 1 });
  });

  it("com custo gravado, o valor digitado deixa de valer", () => {
    expect(broadcastCostOf(new Map([["b", cost("b", 6434, { delivered: 200 })]]), 1, 200, 35)).toMatchObject({ cents: 6434, source: "recorded" });
  });

  it("sem disparo vinculado não há custo; sem valor digitado mostra o gravado (zero)", () => {
    expect(broadcastCostOf(empty, 0, 0, 35)).toEqual({ cents: null, source: "none", withoutCost: 0 });
    expect(broadcastCostOf(empty, 1, 10, null)).toMatchObject({ cents: 0, source: "recorded" });
  });
});
