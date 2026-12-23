import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Assistente de agente: uma conta não lê nem altera o agente de outra.
 * Roda com `CRM_TEST_DATABASE_URL` (ou `TEST_DATABASE_URL`) num PostgreSQL local
 * de teste, com as mesmas travas do teste de isolamento (SEG-02).
 */

vi.mock("@/auth", () => ({ auth: vi.fn(async () => null) }));
vi.mock("@/lib/session", async () => (await import("./helpers/session-mock")).withPermissions({
  requireSession: vi.fn(), requireTenant: vi.fn(), requireOwner: vi.fn(), requireSuperadmin: vi.fn(), requireGuest: vi.fn(),
}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()), cookies: vi.fn(async () => ({ get: () => undefined, set: vi.fn(), delete: vi.fn() })) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn(), updateTag: vi.fn() }));

const testUrl = (process.env.CRM_TEST_DATABASE_URL ?? process.env.TEST_DATABASE_URL)?.trim();
const loopback = new Set(["127.0.0.1", "localhost", "[::1]"]);

describe.skipIf(!testUrl)("assistente: isolamento entre contas no PostgreSQL", () => {
  let prisma: typeof import("@/lib/prisma").prisma;
  let service: typeof import("@/modules/agent-assistant/service");
  const A = { tenantId: "", userId: "", agentId: "" };
  const B = { tenantId: "", userId: "", agentId: "" };

  async function seed(label: string, into: typeof A) {
    const suffix = randomUUID().slice(0, 8);
    const tenant = await prisma.tenant.create({ data: { name: `Assistente ${label} ${suffix}`, onboardingCompleted: true } });
    const user = await prisma.user.create({ data: { tenantId: tenant.id, email: `assistente-${label}-${suffix}@fechai.test`, name: `Dono ${label}`, role: "OWNER" } });
    const agent = await prisma.agent.create({ data: { tenantId: tenant.id, name: `Agente ${label}`, isPrimary: true, enabled: true } });
    Object.assign(into, { tenantId: tenant.id, userId: user.id, agentId: agent.id });
  }

  beforeAll(async () => {
    if (!testUrl) throw new Error("Defina CRM_TEST_DATABASE_URL.");
    const target = new URL(testUrl);
    const databaseName = decodeURIComponent(target.pathname.slice(1));
    if (!["postgres:", "postgresql:"].includes(target.protocol) || !loopback.has(target.hostname)
      || !/(?:^|[_-])(test|teste|sandbox|lab)(?:$|[_-])/i.test(databaseName)) {
      throw new Error("A base do teste deve ser um PostgreSQL local de teste.");
    }
    vi.stubEnv("DATABASE_URL", testUrl);
    prisma = (await import("@/lib/tenant-scope")).systemClient((await import("@/lib/prisma")).prisma, "teste: preparação");
    service = await import("@/modules/agent-assistant/service");
    await seed("A", A);
    await seed("B", B);
  }, 30_000);

  afterAll(async () => {
    try {
      if (prisma) await prisma.tenant.deleteMany({ where: { id: { in: [A.tenantId, B.tenantId].filter(Boolean) } } });
    } finally {
      await (await import("@/lib/prisma")).prisma.$disconnect();
      vi.unstubAllEnvs();
    }
  });

  const enabledOf = async (agentId: string, tenantId: string) =>
    (await prisma.agent.findFirst({ where: { id: agentId, tenantId }, select: { enabled: true } }))?.enabled;

  it("a conta A não propõe mudança no agente da B", async () => {
    const result = await service.proposeChange({ tenantId: A.tenantId, userId: A.userId, agentId: B.agentId }, "agent_enabled", { enabled: false });
    expect(result.ok).toBe(false);
    expect(await prisma.assistantChange.count({ where: { agentId: B.agentId } })).toBe(0);
  });

  it("a conta A não vê, aplica, desfaz nem recusa a proposta da B", async () => {
    const actorB = { tenantId: B.tenantId, userId: B.userId, agentId: B.agentId };
    const proposed = await service.proposeChange(actorB, "agent_enabled", { enabled: false });
    expect(proposed.ok).toBe(true);
    if (!proposed.ok) return;
    const id = proposed.value.id;
    const asA = { tenantId: A.tenantId, userId: A.userId, agentId: A.agentId };
    const asAOnB = { tenantId: A.tenantId, userId: A.userId, agentId: B.agentId };

    for (const actor of [asA, asAOnB]) {
      expect(await service.getChange(actor, id)).toBeNull();
      expect((await service.applyChange(actor, id, { confirmed: true })).ok).toBe(false);
      expect((await service.undoChange(actor, id)).ok).toBe(false);
      expect((await service.rejectChange(actor, id)).ok).toBe(false);
      expect((await service.listChanges(actor)).some((c) => c.id === id)).toBe(false);
    }
    expect(await enabledOf(B.agentId, B.tenantId)).toBe(true);
    expect((await prisma.assistantChange.findFirst({ where: { id, tenantId: B.tenantId } }))?.status).toBe("pending");
  });

  it("a mesma conta aplica e desfaz, e a tela manual lê o mesmo valor", async () => {
    const actorB = { tenantId: B.tenantId, userId: B.userId, agentId: B.agentId };
    const proposed = await service.proposeChange(actorB, "agent_enabled", { enabled: false });
    expect(proposed.ok).toBe(true);
    if (!proposed.ok) return;
    expect((await service.applyChange(actorB, proposed.value.id)).ok).toBe(true);
    expect(await enabledOf(B.agentId, B.tenantId)).toBe(false);
    expect((await service.undoChange(actorB, proposed.value.id)).ok).toBe(true);
    expect(await enabledOf(B.agentId, B.tenantId)).toBe(true);
    expect(await enabledOf(A.agentId, A.tenantId)).toBe(true);
  });

  it("pedido registrado em agente de outra conta não é gravado", async () => {
    await service.recordUnmetRequest({ tenantId: A.tenantId, userId: A.userId, agentId: B.agentId }, "pedido de fora");
    expect(await prisma.assistantRequest.count({ where: { agentId: B.agentId } })).toBe(0);
  });
});
