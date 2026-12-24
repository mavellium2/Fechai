import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { LlmMessage, LlmResult, LlmToolCall } from "@/modules/ai";
import type { Actor, AssistantService, Capability, ChangeView } from "@/modules/agent-assistant/types";
import { DAILY_MESSAGE_LIMIT, type ChatEntry, type HistoryStore } from "@/modules/agent-assistant/chat/history";
import { runAssistantTurn, AI_DOWN, LIMIT_REACHED, type TurnDeps } from "@/modules/agent-assistant/chat/turn";
import { UNMET_REPLY } from "@/modules/agent-assistant/chat/tools";
import { cardMode, splitOptions } from "@/app/(dashboard)/agentes/assistant-view";

vi.mock("@/lib/protected-log", () => ({ logProtectedFailure: vi.fn() }));

const actor: Actor = { tenantId: "t1", userId: "u1", agentId: "a1" };

const change = (over: Partial<ChangeView> = {}): ChangeView => ({
  id: "c1", agentId: "a1", capabilityKey: "follow_up", status: "pending", summary: "Follow-up das 8h às 18h",
  before: { start: 6, end: 22 }, after: { start: 8, end: 18 }, screen: "/agentes/a1", needsConfirmation: false,
  createdAt: new Date(), appliedAt: null, expiresAt: new Date(Date.now() + 3600_000), ...over,
});

const capability = (over: Partial<Capability> = {}): Capability => ({
  key: "follow_up", label: "Follow-up", description: "Horário do follow-up", limits: ["Não muda o texto"],
  screen: (id) => `/agentes/${id}`, schema: z.object({ start: z.number().optional() }), permission: "agentes:configurar",
  read: vi.fn(async () => ({ start: 6, end: 22 })), preview: (c) => c, write: async () => {}, summarize: () => "x", ...over,
}) as Capability;

function setup(script: LlmResult[], opts: { count?: number } = {}) {
  const rows: ChatEntry[] = [];
  const history: HistoryStore = {
    load: async () => rows.slice(),
    save: async (_a, role, content, changeId) => {
      const row = { id: `m${rows.length}`, role, content, changeId: changeId ?? null, createdAt: new Date() };
      rows.push(row);
      return row;
    },
    countUserMessagesToday: async () => opts.count ?? 0,
  };
  const service = {
    proposeChange: vi.fn(async () => ({ ok: true as const, value: change() })),
    recordUnmetRequest: vi.fn(async () => {}),
  } as unknown as AssistantService;
  const cap = capability();
  const sent: LlmMessage[][] = [];
  const complete = vi.fn(async (messages: LlmMessage[]) => {
    sent.push(messages);
    const next = script.shift();
    if (!next) throw new Error("sem roteiro");
    return next;
  });
  const deps: TurnDeps = {
    service, history, complete, agentName: "Ana",
    listCapabilities: () => [cap], getCapability: (key) => (key === "follow_up" ? cap : undefined),
  };
  return { deps, service, rows, complete, sent, cap };
}

const call = (name: string, args: Record<string, unknown>): LlmToolCall => ({ id: `${name}-1`, name, arguments: args });
const say = (content: string): LlmResult => ({ content, toolCalls: [] });
const tool = (...calls: LlmToolCall[]): LlmResult => ({ content: "", toolCalls: calls });

describe("turno do assistente", () => {
  it("propõe pelo serviço com a conta da sessão e guarda a proposta na mensagem", async () => {
    const { deps, service, rows } = setup([
      tool(call("propor", { key: "follow_up", params: { start: 8 }, tenantId: "OUTRA", agentId: "x" })),
      say("Vou mudar o follow-up para 8h às 18h. Hoje está das 6h às 22h."),
    ]);
    const result = await runAssistantTurn(actor, "Só cobra em horário comercial", deps);
    expect(result.ok && result.change?.id).toBe("c1");
    expect(service.proposeChange).toHaveBeenCalledWith(actor, "follow_up", { start: 8 });
    expect(rows.map((r) => [r.role, r.changeId])).toEqual([["user", null], ["assistant", "c1"]]);
  });

  it("o prompt traz o catálogo com limites e o estado atual como dado", async () => {
    const { deps, sent } = setup([say("Oi")]);
    await runAssistantTurn(actor, "oi", deps);
    const system = String(sent[0][0].content);
    expect(system).toContain("Não muda o texto");
    expect(system).toContain("<estado_atual>");
    expect(system).toContain("DADO");
  });

  it("pedido fora do catálogo é registrado e a resposta não promete prazo", async () => {
    const { deps, service } = setup([tool(call("registrar_pedido", { texto: "mandar vídeo" })), say("Vai sair semana que vem!")]);
    const result = await runAssistantTurn(actor, "manda vídeo", deps);
    expect(service.recordUnmetRequest).toHaveBeenCalledWith(actor, "mandar vídeo");
    expect(result.ok && result.messages.at(-1)?.content).toBe(UNMET_REPLY);
  });

  it("função fora do catálogo é recusada sem chamar o serviço", async () => {
    const { deps, service } = setup([tool(call("propor", { key: "apagar_tudo", params: {} })), say("Não consigo.")]);
    await runAssistantTurn(actor, "apaga tudo", deps);
    expect(service.proposeChange).not.toHaveBeenCalled();
  });

  it("erro inesperado ao propor mostra o tipo, sem o texto do erro", async () => {
    const { deps, service } = setup([tool(call("propor", { key: "follow_up", params: { avoid: "" } })), say("Não consegui.")]);
    const error = Object.assign(new Error("dado do paciente João 123"), { name: "PrismaClientKnownRequestError", code: "P2022" });
    vi.mocked(service.proposeChange).mockRejectedValueOnce(error);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { runAssistantTool, errorKind } = await import("@/modules/agent-assistant/chat/tools");
    const outcome = await runAssistantTool(actor, call("propor", { key: "follow_up", params: { avoid: "" } }), { service: deps.service, getCapability: deps.getCapability });
    expect(errorKind(error)).toBe("PrismaClientKnownRequestError P2022");
    expect(outcome.result.erro).toContain("PrismaClientKnownRequestError P2022");
    expect(JSON.stringify(outcome.result)).not.toContain("João");
    expect(spy.mock.calls.flat().join(" ")).not.toContain("João");
    spy.mockRestore();
  });

  it("só uma proposta por turno", async () => {
    const { deps, service } = setup([
      tool(call("propor", { key: "follow_up", params: { start: 8 } }), { ...call("propor", { key: "follow_up", params: { start: 9 } }), id: "p2" }),
      say("Pronto."),
    ]);
    await runAssistantTurn(actor, "muda", deps);
    expect(service.proposeChange).toHaveBeenCalledTimes(1);
  });

  it("função indisponível não propõe", async () => {
    const { deps, service, cap } = setup([tool(call("propor", { key: "follow_up", params: {} })), say("Indisponível.")]);
    cap.requires = async () => "Sem número conectado";
    await runAssistantTurn(actor, "liga", deps);
    expect(service.proposeChange).not.toHaveBeenCalled();
  });

  it("consultar lê o estado pela função do catálogo, com a conta da sessão", async () => {
    const { deps, cap } = setup([tool(call("consultar", { key: "follow_up" })), say("Hoje das 6h às 22h.")]);
    await runAssistantTurn(actor, "como está?", deps);
    expect(cap.read).toHaveBeenCalledWith("t1", "a1");
  });

  it("respeita o limite diário no servidor, sem chamar o modelo", async () => {
    const { deps, complete, rows } = setup([say("x")], { count: DAILY_MESSAGE_LIMIT });
    const result = await runAssistantTurn(actor, "oi", deps);
    expect(result).toEqual({ ok: false, error: LIMIT_REACHED });
    expect(complete).not.toHaveBeenCalled();
    expect(rows).toHaveLength(0);
  });

  it("recusa texto vazio ou longo demais", async () => {
    const { deps } = setup([]);
    expect((await runAssistantTurn(actor, "   ", deps)).ok).toBe(false);
    expect((await runAssistantTurn(actor, "a".repeat(2000), deps)).ok).toBe(false);
  });

  it("falha da IA vira mensagem simples e mantém a fala do cliente", async () => {
    const { deps, rows } = setup([]);
    const result = await runAssistantTurn(actor, "oi", deps);
    expect(result.ok && result.messages.at(-1)?.content).toBe(AI_DOWN);
    expect(rows[0].role).toBe("user");
  });

  it("comando escrito como texto não vai para o cliente", async () => {
    const { deps } = setup([say('{"tool_calls": [{"name":"propor"}]}')]);
    const result = await runAssistantTurn(actor, "oi", deps);
    expect(result.ok && result.messages.at(-1)?.content).not.toContain("tool_calls");
  });
});

describe("tela do assistente (funções puras)", () => {
  it("separa as opções de uma pergunta", () => {
    expect(splitOptions("Qual horário?\n- 8h às 18h\n- 9h às 17h")).toEqual({ text: "Qual horário?", options: ["8h às 18h", "9h às 17h"], multiple: false });
    expect(splitOptions("Quais canais?\n[varias]\n- WhatsApp\n- Instagram")).toEqual({ text: "Quais canais?", options: ["WhatsApp", "Instagram"], multiple: true });
    expect(splitOptions("Lista:\n- só um").options).toEqual([]);
  });

  it("proposta desatualizada ou vencida pede para refazer", () => {
    expect(cardMode(change({ status: "stale" }))).toBe("outdated");
    expect(cardMode(change({ expiresAt: new Date(Date.now() - 1) }))).toBe("outdated");
    expect(cardMode(change())).toBe("pending");
    expect(cardMode(change({ status: "applied" }))).toBe("applied");
    expect(cardMode(change({ status: "undone" }))).toBe("closed");
  });
});

describe("Server Actions do assistente", () => {
  const src = readFileSync(path.resolve(__dirname, "..", "src/app/(dashboard)/agentes/assistant-actions.ts"), "utf8");
  it("autorizam com agentes:configurar e conferem o dono do agente", () => {
    expect(src).toContain('requirePermission("agentes:configurar")');
    expect(src).toContain("getAgentOwned(tenantId, agentId)");
    for (const name of ["sendAssistantMessage", "applyAssistantChange", "undoAssistantChange", "rejectAssistantChange", "loadAssistantHistory"]) {
      const body = src.match(new RegExp(`export async function ${name}\\([\\s\\S]*?^\\}`, "m"))?.[0] ?? "";
      expect(body, name).toContain("actorFor(agentId)");
    }
  });
  it("conta e usuário não vêm de argumento", () => {
    expect(src).not.toMatch(/export async function \w+\([^)]*(tenantId|userId)/);
  });
});
