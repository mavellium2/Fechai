import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const testUrl = process.env.CRM_TEST_DATABASE_URL?.trim();

describe.skipIf(!testUrl)("gasto de IA por cliente no PostgreSQL", () => {
  // Um dia que nenhuma outra suíte usa: `AiUsageDaily` é uma linha só para todas as contas.
  const now = new Date("2001-02-10T12:00:00Z");
  const day = new Date("2001-02-10T00:00:00Z");
  const usage = { promptTokens: 100, completionTokens: 20, totalTokens: 120, costMicros: 27 };
  const tenantIds: string[] = [];
  let db: typeof import("@/lib/prisma").prisma;
  let recordUsage: typeof import("@/modules/ai/usage").recordUsage;
  let costs: typeof import("@/modules/ai/tenant-usage");
  let loadAiCosts: typeof import("@/modules/admin/ai-cost").loadAiCosts;

  const total = () => db.aiUsageDaily.findUnique({ where: { provider_day: { provider: "custom", day } } });

  beforeAll(async () => {
    const target = new URL(testUrl!);
    if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || !/(?:^|[_-])(test|teste|sandbox|lab)(?:$|[_-])/i.test(target.pathname.slice(1))) {
      throw new Error("CRM_TEST_DATABASE_URL deve apontar para um PostgreSQL local de teste.");
    }
    vi.stubEnv("DATABASE_URL", testUrl!);
    vi.stubEnv("TENANT_SCOPE_GUARD", "throw");
    vi.useFakeTimers({ toFake: ["Date"], now });
    db = (await import("@/lib/prisma")).prisma;
    ({ recordUsage } = await import("@/modules/ai/usage"));
    costs = await import("@/modules/ai/tenant-usage");
    ({ loadAiCosts } = await import("@/modules/admin/ai-cost"));
    for (const name of ["A", "B"]) {
      const { id } = await db.tenant.create({ data: { name: `Gasto de IA ${name} ${randomUUID()}` } });
      tenantIds.push(id);
    }
  }, 30_000);

  afterAll(async () => {
    try {
      await db?.aiUsageDaily.deleteMany({ where: { day } });
      await db?.tenant.deleteMany({ where: { id: { in: tenantIds } } });
    } finally {
      await db?.$disconnect();
      vi.useRealTimers();
      vi.unstubAllEnvs();
    }
  });

  it("não perde nem mistura respostas simultâneas de clientes diferentes", async () => {
    const [a, b] = tenantIds as [string, string];
    await Promise.all([
      ...Array.from({ length: 15 }, () => recordUsage("custom", usage, a)),
      ...Array.from({ length: 5 }, () => recordUsage("custom", usage, b)),
      recordUsage("custom", usage, null),
    ]);
    expect(await costs.usageOfTenant(a, now)).toEqual({ tokens: 1_800, costMicros: 405 });
    expect(await costs.usageOfTenant(b, now)).toEqual({ tokens: 600, costMicros: 135 });
    expect(await total()).toMatchObject({ requests: 21, totalTokens: 2_520, costMicros: 567, costedTokens: 2_520 });
  });

  it("a lista do admin traz os mesmos números da ficha e diz desde quando conta", async () => {
    const { clients, countedFrom } = await loadAiCosts(now);
    expect(countedFrom).toBe("2001-02-10");
    expect(clients.filter(({ id }) => tenantIds.includes(id)).map(({ id, tokens, costMicros }) => ({ id, tokens, costMicros }))).toEqual([
      { id: tenantIds[0], tokens: 1_800, costMicros: 405 },
      { id: tenantIds[1], tokens: 600, costMicros: 135 },
    ]);
  });

  it("excluir a conta apaga o gasto dela e mantém o total da plataforma", async () => {
    const gone = tenantIds[1]!;
    await db.tenant.delete({ where: { id: gone } });
    expect(await db.aiTenantUsageDaily.count({ where: { tenantId: gone } })).toBe(0);
    expect(await total()).toMatchObject({ requests: 21 });
    // Resposta que termina depois da exclusão: a conta recusa, o total ainda soma.
    await expect(recordUsage("custom", usage, gone)).rejects.toThrow();
    await vi.waitFor(async () => expect(await total()).toMatchObject({ requests: 22 }));
  });
});
