import { beforeEach, describe, expect, it, vi } from "vitest";

type Rec = {
  id: string; tenantId: string; campaignId: string; isTest: boolean; status: string;
  pricingCategory: string | null; pricingType: string | null;
  deliveredAt: Date | null; readAt: Date | null; costMicros: number | null; costedAt: Date | null;
};
type Price = { country: string; category: string; priceMicros: number; validFrom: Date };

const db = vi.hoisted(() => ({
  recipients: [] as Rec[],
  prices: [] as Price[],
  wheres: [] as unknown[],
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    messagePrice: {
      findFirst: async ({ where }: { where: { country: string; category: string; validFrom: { lte: Date } } }) =>
        db.prices
          .filter((p) => p.country === where.country && p.category === where.category && p.validFrom <= where.validFrom.lte)
          .sort((a, b) => b.validFrom.getTime() - a.validFrom.getTime())[0] ?? null,
    },
    broadcastRecipient: {
      findFirst: async ({ where }: { where: { id: string; campaign: { tenantId: string }; costMicros: null } }) => {
        db.wheres.push(where);
        return db.recipients.find((r) => r.id === where.id && r.tenantId === where.campaign.tenantId && r.costMicros === null) ?? null;
      },
      updateMany: async ({ where, data }: { where: { id: string; campaign: { tenantId: string }; costMicros: null }; data: Partial<Rec> }) => {
        db.wheres.push(where);
        const r = db.recipients.find((x) => x.id === where.id && x.tenantId === where.campaign.tenantId && x.costMicros === null);
        if (!r) return { count: 0 };
        Object.assign(r, data);
        return { count: 1 };
      },
      groupBy: async ({ where }: { where: { campaign: { AND: { tenantId?: string }[] } } }) => {
        db.wheres.push(where);
        // Resumo suficiente para os testes de soma: entregues/lidos por disparo.
        const tenantId = where.campaign.AND.find((a) => a.tenantId)?.tenantId;
        const groups = new Map<string, Rec[]>();
        for (const r of db.recipients.filter((x) => x.tenantId === tenantId && (x.deliveredAt || x.readAt)))
          groups.set(`${r.campaignId}:${r.isTest}`, [...(groups.get(`${r.campaignId}:${r.isTest}`) ?? []), r]);
        return [...groups.values()].map((rs) => ({
          campaignId: rs[0].campaignId, isTest: rs[0].isTest,
          _count: { _all: rs.length }, _sum: { costMicros: rs.reduce((a, r) => a + (r.costMicros ?? 0), 0) },
        }));
      },
    },
  },
}));
vi.mock("@/lib/protected-log", () => ({ logProtectedFailure: vi.fn() }));

import { priceFor, settleRecipientCost, loadBroadcastCosts, sumBroadcastCosts } from "@/modules/broadcasts/cost";
import { logProtectedFailure } from "@/lib/protected-log";

const T0 = new Date("2026-10-01T03:00:00Z");
const DAY = new Date("2026-12-10T12:00:00Z");
const rec = (o: Partial<Rec> = {}): Rec => ({
  id: "r1", tenantId: "t1", campaignId: "c1", isTest: false, status: "sent",
  pricingCategory: "marketing", pricingType: "regular",
  deliveredAt: DAY, readAt: null, costMicros: null, costedAt: null, ...o,
});

beforeEach(() => {
  vi.clearAllMocks();
  db.recipients = [];
  db.wheres = [];
  db.prices = [
    { country: "BR", category: "marketing", priceMicros: 321_700, validFrom: T0 },
    { country: "BR", category: "utility", priceMicros: 35_000, validFrom: T0 },
  ];
});

describe("priceFor", () => {
  it("preço em vigor, gratuito e ausente", async () => {
    expect(await priceFor("marketing", "regular", "BR", DAY)).toBe(321_700);
    expect(await priceFor("service", "free_customer_service", "BR", DAY)).toBe(0);
    expect(await priceFor("authentication", "regular", "BR", DAY)).toBeNull();
    expect(await priceFor("marketing", "regular", "BR", new Date("2026-09-01"))).toBeNull();
    expect(await priceFor("marketing", "regular", "US", DAY)).toBeNull();
    expect(await priceFor("marketing", null, "BR", DAY)).toBeNull();
  });
  it("usa o maior validFrom até a data da entrega", async () => {
    db.prices.push({ country: "BR", category: "marketing", priceMicros: 400_000, validFrom: new Date("2027-01-01") });
    expect(await priceFor("marketing", "regular", "BR", DAY)).toBe(321_700);
    expect(await priceFor("marketing", "regular", "BR", new Date("2027-02-01"))).toBe(400_000);
  });
});

describe("settleRecipientCost", () => {
  it("200 mensagens de marketing a R$ 0,3217 somam R$ 64,34", async () => {
    db.recipients = Array.from({ length: 200 }, (_, i) => rec({ id: `r${i}` }));
    for (const r of db.recipients) await settleRecipientCost("t1", r.id);
    const costs = await loadBroadcastCosts("t1");
    expect(costs.get("c1")?.costCents).toBe(6434);
  });
  it("falhou ou só enviada não soma", async () => {
    db.recipients = [rec({ deliveredAt: null })];
    await settleRecipientCost("t1", "r1");
    expect(db.recipients[0].costMicros).toBeNull();
  });
  it("sem cobrança informada não grava", async () => {
    db.recipients = [rec({ pricingType: null, pricingCategory: null })];
    await settleRecipientCost("t1", "r1");
    expect(db.recipients[0].costMicros).toBeNull();
  });
  it("free_customer_service custa zero", async () => {
    db.recipients = [rec({ pricingType: "free_customer_service", pricingCategory: "service" })];
    await settleRecipientCost("t1", "r1");
    expect(db.recipients[0].costMicros).toBe(0);
  });
  it("lida sem entrega conta, com a data da leitura", async () => {
    db.recipients = [rec({ deliveredAt: null, readAt: DAY })];
    await settleRecipientCost("t1", "r1");
    expect(db.recipients[0].costMicros).toBe(321_700);
  });
  it("aviso repetido grava uma vez e preço novo não altera o calculado", async () => {
    db.recipients = [rec()];
    await settleRecipientCost("t1", "r1");
    const firstAt = db.recipients[0].costedAt;
    db.prices.push({ country: "BR", category: "marketing", priceMicros: 999_999, validFrom: new Date("2026-11-01") });
    await settleRecipientCost("t1", "r1");
    expect(db.recipients[0].costMicros).toBe(321_700);
    expect(db.recipients[0].costedAt).toBe(firstAt);
  });
  it("sem preço fica sem custo, registra o caso e recalcula depois", async () => {
    db.recipients = [rec({ pricingCategory: "authentication" })];
    await settleRecipientCost("t1", "r1");
    expect(db.recipients[0].costMicros).toBeNull();
    expect(logProtectedFailure).toHaveBeenCalled();
    db.prices.push({ country: "BR", category: "authentication", priceMicros: 35_000, validFrom: T0 });
    await settleRecipientCost("t1", "r1");
    expect(db.recipients[0].costMicros).toBe(35_000);
  });
  it("nunca lança e sempre filtra por tenantId", async () => {
    db.recipients = [rec()];
    await settleRecipientCost("outra", "r1");
    expect(db.recipients[0].costMicros).toBeNull();
    expect(db.wheres.every((w) => JSON.stringify(w).includes('"tenantId"'))).toBe(true);
  });
});

describe("totais", () => {
  it("3 disparos de utilidade: R$ 0,04 cada e R$ 0,12 no total", async () => {
    db.recipients = ["a", "b", "c"].map((c) => rec({ id: c, campaignId: c, pricingCategory: "utility" }));
    for (const r of db.recipients) await settleRecipientCost("t1", r.id);
    const costs = await loadBroadcastCosts("t1");
    expect([...costs.values()].map((c) => c.costCents)).toEqual([4, 4, 4]);
    expect(sumBroadcastCosts(costs.values()).totalCents).toBe(12);
  });
  it("arredonda uma vez por disparo, não por mensagem", async () => {
    db.recipients = Array.from({ length: 10 }, (_, i) => rec({ id: `u${i}`, pricingCategory: "utility" }));
    for (const r of db.recipients) await settleRecipientCost("t1", r.id);
    expect((await loadBroadcastCosts("t1")).get("c1")?.costCents).toBe(35); // 10 × 0,035 = 0,35 (por mensagem seria 0,40)
  });
  it("testes entram no custo do disparo, aparecem à parte e não vazam entre contas", async () => {
    db.recipients = [rec({ id: "x", isTest: true }), rec({ id: "y", tenantId: "t2" })];
    for (const r of db.recipients) await settleRecipientCost(r.tenantId, r.id);
    const mine = await loadBroadcastCosts("t1");
    expect(mine.get("c1")).toMatchObject({ costCents: 32, testCents: 32 });
    expect(sumBroadcastCosts(mine.values())).toMatchObject({ totalCents: 32, testCents: 32 });
  });
  it("conta disparos com entrega sem custo", () => {
    const base = { campaignId: "", costCents: 1, testCents: 0, sent: 1, delivered: 1, tests: 0 };
    expect(sumBroadcastCosts([{ ...base, uncosted: 0 }, { ...base, uncosted: 1 }]).withoutCost).toBe(1);
  });
});
