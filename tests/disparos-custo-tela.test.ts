import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  count: vi.fn(),
  findMany: vi.fn(),
  findFirst: vi.fn(),
  loadCosts: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { broadcastCampaign: { count: db.count, findMany: db.findMany, findFirst: db.findFirst } },
}));
vi.mock("@/modules/broadcasts/health", () => ({
  getBroadcastWorkerHealth: async () => ({ online: true, error: null }),
}));
vi.mock("@/modules/broadcasts/funnel", async (importActual) => ({
  ...(await importActual<typeof import("@/modules/broadcasts/funnel")>()),
  loadBroadcastAttendance: async () => new Set<string>(),
}));
vi.mock("@/modules/broadcasts/cost", async (importActual) => ({
  ...(await importActual<typeof import("@/modules/broadcasts/cost")>()),
  loadBroadcastCosts: db.loadCosts,
}));

import { getBroadcastSummary, listBroadcastPage } from "@/modules/broadcasts/queries";

const cost = (campaignId: string, costCents: number, extra = {}) => ({
  campaignId, costCents, testCents: 0, sent: 10, delivered: 10, uncosted: 0, tests: 0, ...extra,
});
const row = (id: string) => ({
  id, name: id, status: "completed", createdAt: new Date("2026-12-01T12:00:00Z"), error: null,
  retryOfCampaignId: null, scheduledAt: null, timezone: "America/Sao_Paulo", windowStart: null,
  windowEnd: null, nextAttemptAt: new Date("2026-12-01T12:00:00Z"), confirmedByLabel: null,
  confirmedAt: null, finishedAt: null, template: { name: "oferta" }, recipients: [],
});
const NOW = new Date("2026-12-24T15:00:00Z");

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  vi.clearAllMocks();
  db.count.mockResolvedValue(45);
  db.findMany.mockResolvedValue([row("a"), row("b")]);
  // 45 disparos no filtro; só dois estão na página.
  db.loadCosts.mockResolvedValue(
    new Map([
      ["a", cost("a", 4)],
      ["b", cost("b", 4)],
      ...Array.from({ length: 43 }, (_, i) => [`x${i}`, cost(`x${i}`, 4, i < 2 ? { uncosted: 3 } : {})] as const),
    ]),
  );
});

describe("lista de disparos com custo", () => {
  it("o total é do filtro inteiro e cada card traz o seu custo", async () => {
    const page = await listBroadcastPage("t1", { page: 1 });
    expect(page.items).toHaveLength(2);
    expect(page.items.map((i) => i.cost?.costCents)).toEqual([4, 4]);
    expect(page.costTotal).toEqual({ totalCents: 45 * 4, testCents: 0, withoutCost: 2 });
  });

  it("o custo e a lista usam o mesmo filtro, sempre com a conta", async () => {
    await listBroadcastPage("t1", { query: "natal", status: "completed", period: { periodo: "all" } });
    const listWhere = db.findMany.mock.calls[0][0].where;
    expect(listWhere).toMatchObject({
      tenantId: "t1",
      status: "completed",
      name: { contains: "natal", mode: "insensitive" },
    });
    expect(db.count.mock.calls[0][0].where).toEqual(listWhere);
    expect(db.loadCosts).toHaveBeenCalledWith("t1", listWhere);
  });

  it("padrão é este mês, com a data do disparo e não a da criação", async () => {
    const page = await listBroadcastPage("t1", {});
    expect(page.period).toEqual({ key: "this_month", label: "Este mês" });
    const where = db.findMany.mock.calls[0][0].where;
    expect(where.createdAt).toBeUndefined();
    expect(where.OR).toHaveLength(4);
    expect(where.OR[1]).toMatchObject({
      scheduledAt: { gte: new Date("2026-12-01T03:00:00Z"), lt: new Date("2027-01-01T03:00:00Z") },
    });
  });

  it("trocar o período muda a lista e o total juntos", async () => {
    await listBroadcastPage("t1", { period: { periodo: "this_month" } });
    await listBroadcastPage("t1", { period: { periodo: "last_month" } });
    const [a, b] = db.findMany.mock.calls.map((c) => c[0].where);
    expect(a.OR[1].scheduledAt.gte).toEqual(new Date("2026-12-01T03:00:00Z"));
    expect(b.OR[1].scheduledAt.gte).toEqual(new Date("2026-11-01T03:00:00Z"));
    const [, wa] = db.loadCosts.mock.calls[0];
    const [, wb] = db.loadCosts.mock.calls[1];
    expect(wa).toEqual(a);
    expect(wb).toEqual(b);
  });

  it("todo o período não limita a data", async () => {
    await listBroadcastPage("t1", { period: { periodo: "all" } });
    expect(db.findMany.mock.calls[0][0].where.OR).toBeUndefined();
  });
});

describe("detalhe do disparo", () => {
  it("traz o mesmo custo da lista, da mesma fonte, com a conta", async () => {
    db.findFirst.mockResolvedValue(row("a"));
    const summary = await getBroadcastSummary("t1", "a");
    expect(summary?.cost).toEqual(cost("a", 4));
    expect(db.findFirst.mock.calls[0][0].where).toEqual({ id: "a", tenantId: "t1" });
    expect(db.loadCosts).toHaveBeenCalledWith("t1", { id: "a", tenantId: "t1" });
  });

  it("disparo de outra conta não existe", async () => {
    db.findFirst.mockResolvedValue(null);
    expect(await getBroadcastSummary("t2", "a")).toBeNull();
  });
});
