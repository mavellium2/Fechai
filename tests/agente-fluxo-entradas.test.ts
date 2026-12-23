import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPath, continuePath, flowFor, parseEntry, pickEntry } from "@/modules/first-agent/entry";
import { activationGate } from "@/modules/first-agent/gate";
import { isDraft } from "@/modules/first-agent/drafts";
import { draftProgress, panelItems, progressOf } from "@/modules/first-agent/brief-panel";
import type { AgentBrief, BriefField } from "@/modules/agent-brief/types";

describe("qual entrada usar", () => {
  it("sem agente ativado nem rascunho, é o primeiro agente", () => {
    expect(pickEntry({ activated: 0, drafts: 0 })).toBe("primeiro");
  });
  it("com agente ativado ou rascunho, é um agente novo", () => {
    expect(pickEntry({ activated: 1, drafts: 0 })).toBe("novo");
    expect(pickEntry({ activated: 0, drafts: 1 })).toBe("novo");
  });
  it("lê só as três entradas da URL", () => {
    expect(parseEntry("copia")).toBe("copia");
    expect(parseEntry("qualquer")).toBeNull();
    expect(parseEntry(undefined)).toBeNull();
  });
  it("monta o fluxo do contrato; cópia sem origem vira novo", () => {
    expect(flowFor("primeiro")).toEqual({ mode: "agent_flow", entry: "primeiro" });
    expect(flowFor("copia", "a9")).toEqual({ mode: "agent_flow", entry: "copia", copyFromAgentId: "a9" });
    expect(flowFor("copia")).toEqual({ mode: "agent_flow", entry: "novo" });
  });
  it("monta os endereços da tela de criação", () => {
    expect(createPath("a1", "novo")).toBe("/agentes/a1/criar?entrada=novo");
    expect(createPath("a1", "copia", "a0")).toBe("/agentes/a1/criar?entrada=copia&de=a0");
    expect(continuePath("a1")).toBe("/agentes/a1/criar");
  });
});

describe("botão Ativar", () => {
  const ok = { blockers: [], connected: true, hasActivated: false, reuse: false };
  it("libera com tudo pronto", () => expect(activationGate(ok)).toEqual({ canActivate: true, reason: null }));
  it("bloqueia com o motivo escrito quando falta configurar", () => {
    const gate = activationGate({ ...ok, blockers: ["o preço"] });
    expect(gate).toEqual({ canActivate: false, reason: "Para ativar, falta: o preço." });
  });
  it("bloqueia sem WhatsApp conectado", () => {
    const gate = activationGate({ ...ok, connected: false });
    expect(gate.canActivate).toBe(false);
    expect(gate.reason).toMatch(/WhatsApp/);
  });
  it("a partir do segundo agente, pede um clique para reaproveitar o número", () => {
    expect(activationGate({ ...ok, hasActivated: true }).canActivate).toBe(false);
    expect(activationGate({ ...ok, hasActivated: true, reuse: true }).canActivate).toBe(true);
  });
});

describe("rascunhos", () => {
  const brief = { version: 1, startedAt: "x" };
  it("é rascunho: desligado, com ficha ainda aberta", () => {
    expect(isDraft({ enabled: false, archived: false, brief })).toBe(true);
  });
  it("não é: ligado, arquivado, sem ficha ou já concluído", () => {
    expect(isDraft({ enabled: true, archived: false, brief })).toBe(false);
    expect(isDraft({ enabled: false, archived: true, brief })).toBe(false);
    expect(isDraft({ enabled: false, archived: false, brief: null })).toBe(false);
    expect(isDraft({ enabled: false, archived: false, brief: { ...brief, completedAt: "y" } })).toBe(false);
  });
  it("diz onde parou, em palavras simples", () => {
    expect(draftProgress("B5")).toBe("Parou em: preço");
    expect(draftProgress(null)).toBe("Ainda não começou a responder");
  });
});

describe("ficha em blocos", () => {
  const field = <T,>(value: T | null, state: BriefField<T>["state"]): BriefField<T> => ({ value, state, origin: "dono", updatedAt: "x" });
  const brief = {
    version: 1, startedAt: "x",
    role: field("atender_agendar" as const, "confirmado"),
    audience: field(null, "vazio"),
    tasks: field(["tirar dúvidas"], "a_confirmar"),
    schedulingMode: field(null, "pulado"),
    pricePolicy: field(null, "vazio"),
    ask: field(null, "vazio"),
    handoff: field(null, "vazio"),
    agentHours: field(null, "vazio"),
    knowledge: field(null, "vazio"),
  } as unknown as AgentBrief;

  it("mostra o estado de cada item e só os que se aplicam", () => {
    const items = panelItems(brief, ["B2", "B3", "B4", "B5"]);
    expect(items.map((i) => [i.code, i.status])).toEqual([["B1", "feito"], ["B2", "pendente"], ["B3", "a_confirmar"], ["B4", "pulado"], ["B5", "pendente"]]);
    expect(items[0].summary).toBe("Atender e agendar");
    expect(items[2].changeRequest).toMatch(/^Quero mudar/);
  });
  it("o progresso conta blocos (feito ou pulado), não perguntas", () => {
    const items = panelItems(brief, ["B2", "B3", "B4", "B5"]);
    expect(progressOf(items)).toEqual({ done: 2, total: 5, percent: 40 });
  });
});

describe("criar o rascunho", () => {
  const db = vi.hoisted(() => ({ agents: [] as { id: string; tenantId: string; enabled: boolean; name: string }[], limit: 5 }));
  const prismaMock = vi.hoisted(() => ({
    agent: { update: vi.fn(async ({ where, data }: { where: { id: string; tenantId: string }; data: { enabled: boolean } }) => {
      const row = db.agents.find((a) => a.id === where.id && a.tenantId === where.tenantId);
      if (row) Object.assign(row, data);
      return row;
    }) },
  }));
  const manage = vi.hoisted(() => ({
    getAgentOwned: vi.fn(async (tenantId: string, id: string) => db.agents.find((a) => a.id === id && a.tenantId === tenantId) ?? null),
    getAgentUsage: vi.fn(async (tenantId: string) => {
      const used = db.agents.filter((a) => a.tenantId === tenantId).length;
      return { used, limit: db.limit, remaining: db.limit - used, canCreate: used < db.limit };
    }),
    createAgent: vi.fn(async (tenantId: string, name: string) => {
      const row = { id: `n${db.agents.length}`, tenantId, enabled: true, name };
      db.agents.push(row);
      return row;
    }),
  }));
  const drafts = vi.hoisted(() => ({ countForEntry: vi.fn(async () => ({ activated: 0, drafts: 0 })) }));
  const recordAudit = vi.hoisted(() => vi.fn(async () => {}));
  vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
  vi.mock("@/modules/audit/log", () => ({ recordAudit }));
  vi.mock("@/modules/agents/manage", () => manage);
  vi.mock("@/modules/first-agent/drafts", async (original) => ({ ...(await original<typeof import("@/modules/first-agent/drafts")>()), countForEntry: drafts.countForEntry }));

  beforeEach(() => {
    vi.clearAllMocks();
    db.limit = 5;
    db.agents = [{ id: "a0", tenantId: "t1", enabled: true, name: "Atendimento da clínica" }];
    drafts.countForEntry.mockResolvedValue({ activated: 1, drafts: 0 });
  });

  it("cria desligado, com nome provisório, e leva a entrada novo", async () => {
    const { createDraftAgent } = await import("@/modules/first-agent/create");
    const result = await createDraftAgent("t1");
    expect(result).toMatchObject({ ok: true, entry: "novo", path: expect.stringContaining("/criar?entrada=novo") });
    const created = db.agents.find((a) => a.id !== "a0")!;
    expect(created).toMatchObject({ name: "Novo agente", enabled: false });
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ event: "agent.created", after: { name: "Novo agente", enabled: false } }));
  });

  it("conta sem agente ativado nem rascunho entra pelo primeiro", async () => {
    drafts.countForEntry.mockResolvedValue({ activated: 0, drafts: 0 });
    const { createDraftAgent } = await import("@/modules/first-agent/create");
    expect(await createDraftAgent("t1")).toMatchObject({ ok: true, entry: "primeiro" });
  });

  it("cópia cria rascunho sem o nome nem o público do original", async () => {
    const { createDraftAgent } = await import("@/modules/first-agent/create");
    const result = await createDraftAgent("t1", { copyFromAgentId: "a0" });
    expect(result).toMatchObject({ ok: true, entry: "copia", path: expect.stringContaining("entrada=copia&de=a0") });
    const created = db.agents.find((a) => a.id !== "a0")!;
    expect(created.name).toBe("Novo agente");
    expect(created.enabled).toBe(false);
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ meta: expect.objectContaining({ copiedFrom: "a0" }) }));
  });

  it("não copia agente de outra conta", async () => {
    const { createDraftAgent } = await import("@/modules/first-agent/create");
    const result = await createDraftAgent("t2", { copyFromAgentId: "a0" });
    expect(result).toEqual({ ok: false, error: "Agente não encontrado." });
    expect(manage.createAgent).not.toHaveBeenCalled();
  });

  it("respeita o limite do plano", async () => {
    db.limit = 1;
    const { createDraftAgent } = await import("@/modules/first-agent/create");
    const result = await createDraftAgent("t1");
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("plano permite 1") });
    expect(manage.createAgent).not.toHaveBeenCalled();
  });
});
