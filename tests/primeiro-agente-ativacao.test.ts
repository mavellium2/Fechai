import { beforeEach, describe, expect, it, vi } from "vitest";

type Agent = { id: string; tenantId: string; name: string; enabled: boolean; archived: boolean; brief: unknown };

const db = vi.hoisted(() => ({
  agents: [] as Agent[],
  tenants: {} as Record<string, { name: string; status: string; metaWhatsappEnabled: boolean; onboardingCompleted: boolean }>,
  sessions: [] as { tenantId: string; status: string; completedAt: Date | null }[],
}));

const prisma = vi.hoisted(() => {
  const tx = {
    agent: { update: vi.fn() },
    onboardingSession: { updateMany: vi.fn() },
    tenant: { update: vi.fn() },
  };
  return {
    tx,
    agent: {
      findFirst: vi.fn(async ({ where }: { where: { id: string; tenantId: string } }) =>
        db.agents.find((a) => a.id === where.id && a.tenantId === where.tenantId && !a.archived) ?? null),
      count: vi.fn(async ({ where }: { where: { tenantId: string; enabled: boolean } }) =>
        db.agents.filter((a) => a.tenantId === where.tenantId && !a.archived && a.enabled === where.enabled).length),
      update: vi.fn(async ({ where, data }: { where: { id: string; tenantId: string }; data: Partial<Agent> }) => {
        const agent = db.agents.find((a) => a.id === where.id && a.tenantId === where.tenantId);
        if (!agent) throw new Error("não encontrado");
        return Object.assign(agent, data);
      }),
    },
    tenant: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => db.tenants[where.id] ?? null),
      update: vi.fn(async () => ({})),
    },
    onboardingSession: {
      updateMany: vi.fn(async ({ where, data }: { where: { tenantId: string; status?: { in: string[] }; completedAt?: null }; data: object }) => {
        const rows = db.sessions.filter((s) => s.tenantId === where.tenantId && (!where.status || where.status.in.includes(s.status)) && (where.completedAt === undefined || s.completedAt === null));
        rows.forEach((row) => Object.assign(row, data));
        return { count: rows.length };
      }),
    },
    $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  };
});

const blockers = vi.hoisted(() => vi.fn(async () => [] as string[]));
const channels = vi.hoisted(() => ({
  replyingChannels: vi.fn(async () => [{ id: "c1" }]),
  confirmedByProvider: vi.fn(async () => true),
  alertMavellium: vi.fn(async () => {}),
}));
const recordAudit = vi.hoisted(() => vi.fn(async () => {}));

vi.mock("@/lib/prisma", () => ({ prisma }));
vi.mock("@/modules/audit/log", () => ({ recordAudit }));
vi.mock("@/modules/agent-brief/service", () => ({ agentBriefService: { activationBlockers: blockers } }));
vi.mock("@/modules/first-agent/channels", () => channels);
const rebuild = vi.hoisted(() => vi.fn(async () => null));
vi.mock("@/modules/agent-builder", () => ({ rebuildIfNeeded: rebuild }));

import { activateAgentById, keepAsDraft } from "@/modules/first-agent/activate";

const agent = (over: Partial<Agent>): Agent => ({ id: "a1", tenantId: "t1", name: "Atendimento", enabled: false, archived: false, brief: { version: 1, startedAt: "2026-12-23" }, ...over });

beforeEach(() => {
  vi.clearAllMocks();
  db.agents = [agent({})];
  db.tenants = { t1: { name: "Clínica", status: "active", metaWhatsappEnabled: false, onboardingCompleted: true }, t2: { name: "Outra", status: "active", metaWhatsappEnabled: false, onboardingCompleted: true } };
  db.sessions = [{ tenantId: "t1", status: "conectado", completedAt: null }];
  blockers.mockResolvedValue([]);
  channels.replyingChannels.mockResolvedValue([{ id: "c1" }]);
  channels.confirmedByProvider.mockResolvedValue(true);
});

describe("activateAgentById", () => {
  it("o primeiro agente liga, avança a sessão para ativo, audita e avisa a Mavellium", async () => {
    const result = await activateAgentById("t1", "a1");
    expect(result).toEqual({ ok: true, already: false, first: true });
    expect(db.agents[0].enabled).toBe(true);
    expect(db.sessions[0]).toMatchObject({ status: "ativo" });
    expect(db.sessions[0].completedAt).toBeInstanceOf(Date);
    expect(prisma.tenant.update).toHaveBeenCalledWith({ where: { id: "t1" }, data: { onboardingCompleted: true } });
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ event: "agent.updated", after: { enabled: true }, meta: expect.objectContaining({ primeiro: true }) }));
    expect(channels.alertMavellium).toHaveBeenCalledTimes(1);
    expect(rebuild).toHaveBeenCalledWith("t1", "a1");
    // a ficha ganha completedAt: desligar depois não devolve o agente à lista de rascunhos
    expect((db.agents[0].brief as { completedAt?: string }).completedAt).toBeTruthy();
  });

  it("o segundo agente liga sem mexer na sessão nem avisar a Mavellium", async () => {
    db.agents = [agent({ id: "a0", enabled: true }), agent({ id: "a1" })];
    db.sessions = [{ tenantId: "t1", status: "ativo", completedAt: new Date() }];
    const result = await activateAgentById("t1", "a1");
    expect(result).toEqual({ ok: true, already: false, first: false });
    expect(prisma.onboardingSession.updateMany).not.toHaveBeenCalled();
    expect(channels.alertMavellium).not.toHaveBeenCalled();
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ meta: expect.objectContaining({ primeiro: false }) }));
  });

  it("não liga com bloqueios e diz o motivo, sem consultar o provedor", async () => {
    blockers.mockResolvedValue(["o preço", "quem ele chama"]);
    const result = await activateAgentById("t1", "a1");
    expect(result).toMatchObject({ ok: false, code: 409, error: "Para ativar, falta: o preço; quem ele chama." });
    expect(channels.confirmedByProvider).not.toHaveBeenCalled();
    expect(db.agents[0].enabled).toBe(false);
  });

  it("não liga se o provedor não confirma o número, mesmo com o banco dizendo conectado", async () => {
    channels.confirmedByProvider.mockResolvedValue(false);
    const result = await activateAgentById("t1", "a1");
    expect(result).toMatchObject({ ok: false, code: 409 });
    expect(db.agents[0].enabled).toBe(false);
    expect(recordAudit).not.toHaveBeenCalled();
  });

  it("é idempotente: clique repetido não religa nem audita de novo", async () => {
    db.agents = [agent({ enabled: true })];
    const result = await activateAgentById("t1", "a1");
    expect(result).toEqual({ ok: true, already: true, first: false });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(recordAudit).not.toHaveBeenCalled();
    expect(channels.alertMavellium).not.toHaveBeenCalled();
  });

  it("agente de outra conta não existe para quem ativa", async () => {
    const result = await activateAgentById("t2", "a1");
    expect(result).toMatchObject({ ok: false, code: 404 });
    expect(db.agents[0].enabled).toBe(false);
    expect(blockers).not.toHaveBeenCalled();
  });

  it("conta suspensa não ativa", async () => {
    db.tenants.t1.status = "suspended";
    expect(await activateAgentById("t1", "a1")).toMatchObject({ ok: false, code: 409 });
    expect(db.agents[0].enabled).toBe(false);
  });
});

describe("keepAsDraft (Conectar depois)", () => {
  it("deixa o agente desligado e tira a sessão pendente da fila do redirecionamento", async () => {
    const result = await keepAsDraft("t1", "a1");
    expect(result).toMatchObject({ ok: true });
    expect(db.agents[0].enabled).toBe(false);
    expect(db.sessions[0].completedAt).toBeInstanceOf(Date);
  });

  it("agente de outra conta: não encontrado e nada muda", async () => {
    expect(await keepAsDraft("t2", "a1")).toMatchObject({ ok: false, code: 404 });
    expect(db.sessions[0].completedAt).toBeNull();
  });
});
