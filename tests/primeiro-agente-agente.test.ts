import { beforeEach, describe, expect, it, vi } from "vitest";

type Agent = { id: string; tenantId: string; name: string; enabled: boolean; isPrimary: boolean; archived: boolean; createdAt: number };

const db = vi.hoisted(() => ({
  agents: [] as Agent[],
  tenants: {} as Record<string, { name: string; planKey: string }>,
}));

const prisma = vi.hoisted(() => ({
  agent: {
    findFirst: vi.fn(async ({ where }: { where: { tenantId: string; archived: boolean } }) => {
      const list = db.agents
        .filter((a) => a.tenantId === where.tenantId && a.archived === where.archived)
        .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.createdAt - b.createdAt);
      return list[0] ? { id: list[0].id, name: list[0].name, enabled: list[0].enabled } : null;
    }),
    count: vi.fn(async ({ where }: { where: { tenantId: string; archived: boolean } }) =>
      db.agents.filter((a) => a.tenantId === where.tenantId && a.archived === where.archived).length),
    create: vi.fn(async ({ data }: { data: { tenantId: string; name: string; isPrimary: boolean } }) => {
      const agent: Agent = { id: `novo${db.agents.length}`, enabled: true, archived: false, createdAt: Date.now(), ...data };
      db.agents.push(agent);
      return agent;
    }),
    update: vi.fn(async ({ where, data }: { where: { id: string; tenantId: string }; data: Partial<Agent> }) => {
      const agent = db.agents.find((a) => a.id === where.id && a.tenantId === where.tenantId);
      if (!agent) throw new Error("não encontrado");
      return Object.assign(agent, data);
    }),
  },
  tenant: { findUnique: vi.fn(async ({ where }: { where: { id: string } }) => db.tenants[where.id] ?? null) },
}));

const recordAudit = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/lib/prisma", () => ({ prisma }));
vi.mock("@/modules/audit/log", () => ({ recordAudit }));

import { resolveFirstAgent } from "@/modules/first-agent/resolve";

const agent = (over: Partial<Agent>): Agent => ({ id: "a1", tenantId: "t1", name: "Agente", enabled: true, isPrimary: true, archived: false, createdAt: 1, ...over });

beforeEach(() => {
  vi.clearAllMocks();
  db.agents = [];
  db.tenants = { t1: { name: "Clínica Exemplo", planKey: "FREE" }, t2: { name: "Outra", planKey: "FREE" } };
});

describe("resolveFirstAgent", () => {
  it("devolve o agente principal e o mantém desligado até ativar", async () => {
    db.agents = [agent({ id: "velho", isPrimary: false, createdAt: 0 }), agent({ id: "principal", enabled: true })];
    const result = await resolveFirstAgent("t1");
    expect(result).toMatchObject({ ok: true, created: false, agent: { id: "principal", enabled: false } });
    expect(db.agents.find((a) => a.id === "principal")!.enabled).toBe(false);
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ event: "agent.updated", after: { enabled: false } }));
    expect(prisma.agent.create).not.toHaveBeenCalled();
  });

  it("depois de ativado, não desliga nem audita", async () => {
    db.agents = [agent({ enabled: true })];
    const result = await resolveFirstAgent("t1", { active: true });
    expect(result).toMatchObject({ ok: true, agent: { enabled: true } });
    expect(prisma.agent.update).not.toHaveBeenCalled();
  });

  it("ignora agente arquivado e cria um desligado com o nome da conta", async () => {
    db.agents = [agent({ id: "arquivado", archived: true })];
    const result = await resolveFirstAgent("t1");
    expect(result).toMatchObject({ ok: true, created: true, agent: { name: "Clínica Exemplo", enabled: false } });
    const created = db.agents.find((a) => a.name === "Clínica Exemplo")!;
    expect(created).toMatchObject({ tenantId: "t1", enabled: false, isPrimary: true });
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ event: "agent.created" }));
  });

  it("recusa criar quando o plano não comporta outro agente", async () => {
    // Conta sem agente ativo, mas já no teto: o limite vem de planOf(planKey).maxAgents.
    vi.resetModules();
    vi.doMock("@/modules/agents/manage", () => ({
      getAgentUsage: async () => ({ used: 0, limit: 0, remaining: 0, canCreate: false }),
      createAgent: vi.fn(),
    }));
    const { resolveFirstAgent: guarded } = await import("@/modules/first-agent/resolve");
    const result = await guarded("t1");
    expect(result).toEqual({ ok: false, error: expect.stringContaining("plano permite 0") });
    expect(db.agents).toHaveLength(0);
    vi.doUnmock("@/modules/agents/manage");
  });

  it("só enxerga os agentes da própria conta", async () => {
    db.agents = [agent({ id: "da-outra", tenantId: "t2", enabled: true })];
    const result = await resolveFirstAgent("t1");
    expect(result).toMatchObject({ ok: true, created: true });
    expect(db.agents.find((a) => a.id === "da-outra")!.enabled).toBe(true);
    expect(prisma.agent.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "t1", archived: false } }));
  });
});
