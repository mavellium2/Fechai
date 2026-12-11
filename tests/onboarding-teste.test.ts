import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Teste do agente no onboarding (docs/SDD/onboarding-conversacional.md, Fase 3):
 * roda em simulação, e a resposta corrigida vale na pergunta seguinte.
 */
type Row = Record<string, unknown>;

const db = vi.hoisted(() => {
  const state = {
    status: "testando" as string,
    messages: [] as { id: string; role: string; content: string }[],
    items: [] as { tenantId: string; question: string; answer: string; origin: string; active: boolean }[],
    needsHuman: false,
  };
  const prisma = {
    onboardingSession: {
      findUnique: vi.fn(async () => ({ status: state.status })),
      updateMany: vi.fn(async ({ where, data }: { where: Row; data: Row }) => {
        if (where.status !== state.status) return { count: 0 };
        state.status = data.status as string;
        return { count: 1 };
      }),
    },
    lead: { findFirst: vi.fn(async () => ({ conversation: { id: "conv1" } })) },
    conversation: {
      updateMany: vi.fn(async () => {
        state.needsHuman = false;
        return { count: 1 };
      }),
      findFirst: vi.fn(async () => ({ needsHuman: state.needsHuman })),
    },
    message: { findMany: vi.fn(async () => [...state.messages].reverse()) },
    knowledgeItem: {
      findMany: vi.fn(async ({ where }: { where: Row }) => state.items.filter((i) => i.tenantId === where.tenantId)),
      updateMany: vi.fn(async ({ where, data }: { where: Row; data: Row }) => {
        const found = state.items.filter((i) => i.tenantId === where.tenantId && i.question === where.question);
        found.forEach((i) => Object.assign(i, data));
        return { count: found.length };
      }),
      create: vi.fn(async ({ data }: { data: (typeof state.items)[number] }) => state.items.push({ ...data, active: true })),
    },
  };
  return { state, prisma };
});

const mocks = vi.hoisted(() => ({
  turn: vi.fn(),
  apply: vi.fn(),
  permission: vi.fn(),
  limit: vi.fn(),
  getOrCreate: vi.fn(),
  fresh: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: db.prisma }));
vi.mock("@/lib/session", () => ({
  PermissionDeniedError: class extends Error {},
  requirePermission: mocks.permission,
}));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: mocks.limit, formatWait: () => "1 minuto" }));
vi.mock("@/modules/agent-engine/orchestrator", () => ({
  resolveAgent: async () => ({ id: "ag1", enabled: false }),
  runAgentTurn: mocks.turn,
}));
vi.mock("@/modules/agent-engine/conversation", () => ({
  getOrCreateConversation: mocks.getOrCreate,
  startFreshTestConversation: mocks.fresh,
}));
vi.mock("@/modules/onboarding-chat/apply", () => ({ applyProfileToAgent: mocks.apply }));

import { PermissionDeniedError } from "@/lib/session";
import { PATCH, POST as open } from "@/app/api/onboarding/test/route";
import { POST as send } from "@/app/api/onboarding/test/messages/route";
import { POST as correct } from "@/app/api/onboarding/test/corrections/route";

const body = (data: unknown) => new Request("http://x", { method: "POST", body: JSON.stringify(data) });

beforeEach(() => {
  process.env.ONBOARDING_CHAT = "1";
  Object.assign(db.state, { status: "testando", messages: [], items: [], needsHuman: false });
  vi.clearAllMocks();
  mocks.permission.mockResolvedValue({ tenantId: "t1" });
  mocks.limit.mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
  mocks.apply.mockResolvedValue({ ok: true, agentId: "ag1" });
  mocks.getOrCreate.mockResolvedValue({ lead: { id: "lead1" }, conversation: { id: "conv1" } });
  mocks.turn.mockImplementation(async ({ userMessage }: { userMessage: string }) => {
    const n = db.state.messages.length;
    db.state.messages.push({ id: `m${n}`, role: "user", content: userMessage }, { id: `m${n + 1}`, role: "assistant", content: "Custa R$ 100." });
    return { status: "ok", reply: "Custa R$ 100.", toolsUsed: [] };
  });
});

describe("rotas do teste", () => {
  it("exigem a chave, a permissão, o status de teste e respeitam o limite", async () => {
    process.env.ONBOARDING_CHAT = "0";
    expect((await send(body({ text: "oi" }))).status).toBe(404);
    process.env.ONBOARDING_CHAT = "1";

    mocks.permission.mockRejectedValueOnce(new (PermissionDeniedError as unknown as new () => Error)());
    expect((await send(body({ text: "oi" }))).status).toBe(403);
    expect(mocks.permission).toHaveBeenLastCalledWith("conta:gerenciar");

    db.state.status = "coletando";
    expect((await send(body({ text: "oi" }))).status).toBe(409);
    db.state.status = "testando";

    mocks.limit.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 30 });
    expect((await send(body({ text: "oi" }))).status).toBe(429);
    expect(mocks.turn).not.toHaveBeenCalled();
  });

  it("não abre o teste quando a ficha não pôde ser aplicada", async () => {
    mocks.apply.mockResolvedValue({ ok: false, error: "Falta o endereço." });
    const res = await open();
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "Falta o endereço." });
  });
});

describe("mensagem de teste", () => {
  it("roda o motor em simulação, numa conversa de teste, com o agente desligado", async () => {
    const res = await send(body({ text: "Quanto custa?" }));
    expect(res.status).toBe(200);
    expect(mocks.getOrCreate).toHaveBeenCalledWith("t1", "sandbox:ag1:onboarding", expect.any(String), { isTest: true });
    expect(mocks.turn).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: "t1", agentId: "ag1", dryRunScheduling: true, skipEnabledCheck: true, skipUsageCheck: true }),
    );
  });

  it("avisa quando o agente chamaria a equipe e volta a responder depois", async () => {
    mocks.turn.mockImplementationOnce(async () => {
      db.state.needsHuman = true;
      return { status: "ok", reply: "Vou chamar alguém.", toolsUsed: ["handoff_human"] };
    });
    expect((await (await send(body({ text: "quero reclamar" }))).json()).handedOff).toBe(true);
    expect((await (await send(body({ text: "oi" }))).json()).handedOff).toBe(false);
    expect(db.prisma.conversation.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "conv1", tenantId: "t1", isTest: true }, data: { agentPaused: false, needsHuman: false } }),
    );
  });
});

describe("correção", () => {
  it("vira conhecimento, aplica no agente e substitui a resposta errada no contexto", async () => {
    await send(body({ text: "Quanto custa?" }));
    const res = await correct(body({ messageId: "m1", correction: "Custa R$ 150." }));
    expect(await res.json()).toMatchObject({ ok: true, applied: true, question: "Quanto custa?" });
    expect(db.state.items).toEqual([{ tenantId: "t1", question: "Quanto custa?", answer: "Custa R$ 150.", origin: "correcao_teste", active: true }]);
    expect(mocks.apply).toHaveBeenCalledWith("t1");

    await send(body({ text: "Quanto custa?" }));
    expect(mocks.turn.mock.lastCall![0].historyOverride).toEqual([
      { role: "user", content: "Quanto custa?" },
      { role: "assistant", content: "Custa R$ 150." },
    ]);

    await correct(body({ messageId: "m1", correction: "Custa R$ 200." }));
    expect(db.state.items).toHaveLength(1);
    expect(db.state.items[0].answer).toBe("Custa R$ 200.");
  });

  it("recusa mensagem que não é uma resposta do teste", async () => {
    await send(body({ text: "oi" }));
    expect((await correct(body({ messageId: "m0", correction: "algo" }))).status).toBe(404);
    expect((await correct(body({ messageId: "de-outra-conta", correction: "algo" }))).status).toBe(404);
    expect(db.state.items).toEqual([]);
  });

  it("guarda a correção mesmo se não der para aplicar agora, e avisa", async () => {
    await send(body({ text: "oi" }));
    mocks.apply.mockResolvedValue({ ok: false, error: "Falhou." });
    const data = await (await correct(body({ messageId: "m1", correction: "Olá!" }))).json();
    expect(data).toMatchObject({ applied: false, warning: expect.stringContaining("Falhou.") });
    expect(db.state.items).toHaveLength(1);
  });
});

describe("sair do teste", () => {
  it("aprovar aplica a ficha e vai para a conexão", async () => {
    expect((await PATCH(body({ status: "conectando" }))).status).toBe(200);
    expect(mocks.apply).toHaveBeenCalledWith("t1");
    expect(db.state.status).toBe("conectando");
  });

  it("não aprova se a ficha não pôde ser aplicada, mas deixa voltar para ajustar", async () => {
    mocks.apply.mockResolvedValue({ ok: false, error: "Falhou." });
    expect((await PATCH(body({ status: "conectando" }))).status).toBe(422);
    expect(db.state.status).toBe("testando");
    expect((await PATCH(body({ status: "coletando" }))).status).toBe(200);
    expect(db.state.status).toBe("coletando");
  });

  it("não aceita outro status", async () => {
    expect((await PATCH(body({ status: "ativo" }))).status).toBe(400);
  });
});
