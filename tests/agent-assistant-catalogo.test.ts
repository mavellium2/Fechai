import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  latestVersion: vi.fn(),
  agent: null as Record<string, unknown> | null,
  getAgentOwned: vi.fn(),
  getFollowUpConfig: vi.fn(),
  saveFollowUpConfig: vi.fn(),
  getHandoffConfig: vi.fn(),
  saveHandoffConfig: vi.fn(),
  tenantActionFindUnique: vi.fn(),
  setActionEnabledCore: vi.fn(),
  setAgentEnabledCore: vi.fn(),
  setAgentBehaviorCore: vi.fn(),
  applyPersonaAnswers: vi.fn(),
  recordChange: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: { tenantAction: { findUnique: m.tenantActionFindUnique } } }));
vi.mock("@/modules/agents/manage", () => ({
  getAgentOwned: m.getAgentOwned,
  getFollowUpConfig: m.getFollowUpConfig,
  saveFollowUpConfig: m.saveFollowUpConfig,
}));
vi.mock("@/modules/crm/handoff", () => ({ getHandoffConfig: m.getHandoffConfig, saveHandoffConfig: m.saveHandoffConfig }));
vi.mock("@/modules/agents/agent-settings", () => ({
  setActionEnabledCore: m.setActionEnabledCore,
  setAgentEnabledCore: m.setAgentEnabledCore,
  setAgentBehaviorCore: m.setAgentBehaviorCore,
}));
vi.mock("@/modules/agent-engine/persona-apply", async (orig) => ({
  ...(await orig<typeof import("@/modules/agent-engine/persona-apply")>()),
  applyPersonaAnswers: m.applyPersonaAnswers,
}));
vi.mock("@/modules/agent-builder/store", () => ({ latestVersion: m.latestVersion }));
vi.mock("@/modules/audit/log", () => ({ recordChange: m.recordChange }));

import { CATALOG, getCapability, listCapabilities } from "@/modules/agent-assistant/catalog";
import { DEFAULT_FOLLOWUP_CONFIG } from "@/modules/follow-up/config";
import { composeSystemPrompt } from "@/modules/agent-engine/persona";

const actor = { tenantId: "t1", userId: "u1", agentId: "a1" };

beforeEach(() => {
  vi.clearAllMocks();
  m.latestVersion.mockResolvedValue(null);
  m.agent = {
    id: "a1", name: "Aurora", enabled: true, listenAudio: true, speakReplies: false, voiceId: null,
    systemPrompt: "", personaDraft: null,
  };
  m.getAgentOwned.mockImplementation(async () => m.agent);
  m.setActionEnabledCore.mockResolvedValue({ ok: true });
  m.setAgentEnabledCore.mockResolvedValue({ ok: true });
  m.setAgentBehaviorCore.mockResolvedValue({ ok: true });
  m.applyPersonaAnswers.mockResolvedValue({ ok: true });
});

describe("catálogo", () => {
  it("tem as 8 funções (fase 1 + agenda, informações do negócio e lembrete), todas com a permissão de configurar agentes", () => {
    expect(listCapabilities().map((c) => c.key).sort()).toEqual(
      ["agent_enabled", "audio", "business_info", "follow_up", "handoff_human", "persona", "reminder", "schedule"],
    );
    for (const c of listCapabilities()) {
      expect(c.permission).toBe("agentes:configurar");
      expect(c.screen("a1")).toBe("/agentes/a1");
      expect(c.limits.length).toBeGreaterThan(0);
    }
    expect(getCapability("persona")).toBe(CATALOG.persona);
    expect(getCapability("nao_existe")).toBeNull();
    expect(getCapability("toString")).toBeNull();
  });

  it("recusa chave extra e vazio em todos os schemas", () => {
    for (const c of listCapabilities()) {
      expect(c.schema.safeParse({ campoInventado: 1 }).success).toBe(false);
    }
    expect(CATALOG.audio.schema.safeParse({}).success).toBe(false);
    expect(CATALOG.persona.schema.safeParse({}).success).toBe(false);
  });
});

describe("follow-up", () => {
  const cap = CATALOG.follow_up;
  const current = { enabled: true, ...DEFAULT_FOLLOWUP_CONFIG, window: { startHour: 6, endHour: 22 } } as never;

  it("preview muda só a janela e não toca no resto", () => {
    const params = cap.schema.parse({ window: { startHour: 8, endHour: 18 } });
    const after = cap.preview(current, params) as Record<string, unknown>;
    expect(after.window).toEqual({ startHour: 8, endHour: 18 });
    expect(after.noReply).toEqual(DEFAULT_FOLLOWUP_CONFIG.noReply);
    expect(after.enabled).toBe(true);
    expect(cap.summarize(current, after as never)).toContain("das 8h às 18h (hoje: das 6h às 22h)");
  });

  it("\"só cobra em horário comercial\" muda horas e dias, sem tocar no prompt", async () => {
    const params = cap.schema.parse({ window: { startHour: 8, endHour: 18, weekdays: [1, 2, 3, 4, 5] } });
    const after = cap.preview(current, params) as Record<string, unknown>;
    expect(after.window).toEqual({ startHour: 8, endHour: 18, weekdays: [1, 2, 3, 4, 5] });
    expect(cap.summarize(current, after as never)).toContain("das 8h às 18h, de segunda a sexta (hoje: das 6h às 22h)");
    expect(cap.schema.safeParse({ window: { startHour: 8, endHour: 18, weekdays: [] } }).success).toBe(false);
    expect(cap.schema.safeParse({ window: { startHour: 8, endHour: 18, weekdays: [7] } }).success).toBe(false);
    m.getFollowUpConfig.mockResolvedValue({ ...DEFAULT_FOLLOWUP_CONFIG, window: { startHour: 6, endHour: 22 } });
    m.tenantActionFindUnique.mockResolvedValue({ enabled: true });
    await cap.write(actor, after as never);
    expect(m.saveFollowUpConfig).toHaveBeenCalledWith("t1", "a1", expect.objectContaining({ window: { startHour: 8, endHour: 18, weekdays: [1, 2, 3, 4, 5] } }));
    expect(m.applyPersonaAnswers).not.toHaveBeenCalled();
  });

  it("19h30 existe: o chat grava hora e minuto", () => {
    const params = cap.schema.parse({ window: { startHour: 7, endHour: 19, endMinute: 30 } });
    const after = cap.preview(current, params) as Record<string, unknown>;
    expect(after.window).toEqual({ startHour: 7, endHour: 19, endMinute: 30 });
    expect(cap.summarize(current, after as never)).toContain("das 7h às 19h30");
    expect(cap.schema.safeParse({ window: { startHour: 9, startMinute: 30, endHour: 9, endMinute: 10 } }).success).toBe(false);
    expect(cap.schema.safeParse({ window: { startHour: 8, endHour: 24, endMinute: 30 } }).success).toBe(false);
  });

  it("valida janela invertida e espera fora do limite", () => {
    expect(cap.schema.safeParse({ window: { startHour: 18, endHour: 8 } }).success).toBe(false);
    expect(cap.schema.safeParse({ noReply: { steps: [{ delayMinutes: 0, message: "oi", ai: false }] } }).success).toBe(false);
  });

  it("write grava pela função da tela, com tenantId, e audita", async () => {
    m.getFollowUpConfig.mockResolvedValue({ ...DEFAULT_FOLLOWUP_CONFIG, window: { startHour: 6, endHour: 22 } });
    m.tenantActionFindUnique.mockResolvedValue({ enabled: true });
    const after = cap.preview(current, cap.schema.parse({ window: { startHour: 8, endHour: 18 } }));
    await cap.write(actor, after);
    expect(m.saveFollowUpConfig).toHaveBeenCalledWith(
      "t1", "a1", expect.objectContaining({ window: { startHour: 8, endHour: 18 } }),
    );
    expect(m.recordChange).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "t1", meta: expect.objectContaining({ via: "assistant" }) }));
    expect(m.setActionEnabledCore).not.toHaveBeenCalled();
  });

  it("write recusa esteira ligada sem mensagem (mesma regra da tela)", async () => {
    const bad = { ...(current as object), noReply: { enabled: true, steps: [] } } as never;
    m.getFollowUpConfig.mockResolvedValue({ ...DEFAULT_FOLLOWUP_CONFIG, window: { startHour: 6, endHour: 22 } });
    await expect(cap.write(actor, bad)).rejects.toThrow(/sem nenhuma mensagem/);
    expect(m.saveFollowUpConfig).not.toHaveBeenCalled();
  });

  it("ligar pelo estado usa o núcleo de ações e sinaliza envio ao contato", async () => {
    m.getFollowUpConfig.mockResolvedValue({ ...DEFAULT_FOLLOWUP_CONFIG, window: { startHour: 6, endHour: 22 } });
    m.tenantActionFindUnique.mockResolvedValue({ enabled: false });
    const off = { ...(current as object), enabled: false } as never;
    await cap.write(actor, current);
    expect(m.setActionEnabledCore).toHaveBeenCalledWith("t1", m.agent, "follow_up", true, expect.anything());
    expect(cap.sendsToContacts!(off, current)).toBe(true);
    expect(cap.sendsToContacts!(current, off)).toBe(false);
    expect(cap.sendsToContacts!(current, current)).toBe(false);
  });

  it("propaga o erro do núcleo (limite do plano)", async () => {
    m.getFollowUpConfig.mockResolvedValue({ ...DEFAULT_FOLLOWUP_CONFIG, window: { startHour: 6, endHour: 22 } });
    m.tenantActionFindUnique.mockResolvedValue({ enabled: false });
    m.setActionEnabledCore.mockResolvedValue({ ok: false, error: "Seu plano permite 3 ações por agente." });
    await expect(cap.write(actor, current)).rejects.toThrow("Seu plano permite 3 ações");
  });
});

describe("persona", () => {
  const cap = CATALOG.persona;
  const answers = {
    agentName: "Aurora", businessName: "Estúdio", sector: "", tone: "formal", writingStyle: "",
    offer: "", avoid: "", objective: "",
  };

  it("preview muda só o campo pedido", () => {
    const current = { ...answers, promptEditedByHand: false };
    const after = cap.preview(current, cap.schema.parse({ tone: "informal" })) as Record<string, unknown>;
    expect(after).toEqual({ ...current, tone: "informal" });
    expect(cap.summarize(current, after as never)).toBe("Muda tom de voz da persona");
  });

  it("read sinaliza prompt editado à mão e summarize avisa", async () => {
    m.agent = { ...m.agent, personaDraft: answers, systemPrompt: composeSystemPrompt(answers) + "\nregra extra" };
    const state = (await cap.read("t1", "a1")) as Record<string, unknown>;
    expect(state.promptEditedByHand).toBe(true);
    expect(m.getAgentOwned).toHaveBeenCalledWith("t1", "a1");
    const after = cap.preview(state as never, { tone: "informal" });
    expect(cap.summarize(state as never, after)).toContain("editado à mão");

    m.agent = { ...m.agent, systemPrompt: composeSystemPrompt(answers) };
    expect(((await cap.read("t1", "a1")) as Record<string, unknown>).promptEditedByHand).toBe(false);
  });

  it("agente construído em camadas: o prompt da versão vigente é a referência, sem falso aviso", async () => {
    m.agent = { ...m.agent, personaDraft: answers, systemPrompt: "Prompt em camadas" };
    m.latestVersion.mockResolvedValue({ prompt: "Prompt em camadas" });
    expect(((await cap.read("t1", "a1")) as Record<string, unknown>).promptEditedByHand).toBe(false);
    m.agent = { ...m.agent, systemPrompt: "Prompt em camadas, ajustado à mão" };
    const state = (await cap.read("t1", "a1")) as Record<string, unknown>;
    expect(state.promptEditedByHand).toBe(true);
    expect(state.handEditedPrompt).toBe("Prompt em camadas, ajustado à mão");
  });

  it("prompt editado à mão exige confirmação para refazer; sem mudança de persona não exige", () => {
    const before = { ...answers, promptEditedByHand: true, handEditedPrompt: "x" } as never;
    const after = cap.preview(before, { tone: "informal" });
    expect(cap.overwritesHandEdit?.(before, after)).toMatch(/editado à mão/);
    expect(cap.overwritesHandEdit?.(before, before)).toBeNull();
    expect(cap.overwritesHandEdit?.({ ...answers, promptEditedByHand: false } as never, { ...answers, tone: "x", promptEditedByHand: false } as never)).toBeNull();
  });

  it("write manda ao núcleo só o que mudou, com tenantId", async () => {
    m.agent = { ...m.agent, personaDraft: answers };
    await cap.write(actor, { ...answers, tone: "informal", promptEditedByHand: false });
    expect(m.applyPersonaAnswers).toHaveBeenCalledWith("t1", "a1", { tone: "informal" }, null, expect.anything());
  });

  it("write sem mudança não chama o núcleo", async () => {
    m.agent = { ...m.agent, personaDraft: answers };
    await cap.write(actor, { ...answers, promptEditedByHand: false });
    expect(m.applyPersonaAnswers).not.toHaveBeenCalled();
  });
});

describe("chamar a equipe", () => {
  const cap = CATALOG.handoff_human;
  const base = {
    enabled: false, notifyGroup: false, groupId: null, groupName: null, groupReason: "", whileWaiting: "continue",
  };

  it("preview junta o pedido e limpa o nome do grupo antigo", () => {
    const current = { ...base, groupId: "1@g.us", groupName: "Equipe" } as never;
    const after = cap.preview(current, cap.schema.parse({ groupReason: "Quando pedirem preço", groupId: "2@g.us" })) as Record<string, unknown>;
    expect(after.groupReason).toBe("Quando pedirem preço");
    expect(after.groupName).toBeNull();
  });

  it("write recusa avisar grupo sem grupo (validador da tela)", async () => {
    m.getHandoffConfig.mockResolvedValue(base);
    await expect(cap.write(actor, { ...base, notifyGroup: true } as never)).rejects.toThrow(/grupo/i);
    expect(m.saveHandoffConfig).not.toHaveBeenCalled();
  });

  it("write grava a config pela função da tela e liga a ação pelo núcleo", async () => {
    m.getHandoffConfig.mockResolvedValue(base);
    m.tenantActionFindUnique.mockResolvedValue({ enabled: false });
    await cap.write(actor, { ...base, enabled: true, groupReason: "preço" } as never);
    expect(m.saveHandoffConfig).toHaveBeenCalledWith("t1", "a1", expect.objectContaining({ groupReason: "preço" }));
    expect(m.setActionEnabledCore).toHaveBeenCalledWith("t1", m.agent, "handoff_human", true, expect.anything());
  });
});

describe("áudio", () => {
  const cap = CATALOG.audio;
  const current = { listenAudio: true, speakReplies: false, voiceRecorded: false } as never;

  it("preview e sinal de envio", () => {
    const after = cap.preview(current, cap.schema.parse({ speakReplies: true }));
    expect(after).toEqual({ listenAudio: true, speakReplies: true, voiceRecorded: false });
    expect(cap.sendsToContacts!(current, after)).toBe(true);
    expect(cap.summarize(current, after)).toBe("Agente responde em áudio");
  });

  it("write chama o núcleo de comportamento só no campo que mudou", async () => {
    await cap.write(actor, { listenAudio: true, speakReplies: true, voiceRecorded: false });
    expect(m.setAgentBehaviorCore).toHaveBeenCalledTimes(1);
    expect(m.setAgentBehaviorCore).toHaveBeenCalledWith("t1", m.agent, "speakReplies", true, expect.anything());
  });

  it("write propaga a recusa de voz não gravada", async () => {
    m.setAgentBehaviorCore.mockResolvedValue({ ok: false, error: "Grave a voz do agente antes de ligar a resposta em áudio." });
    await expect(cap.write(actor, { listenAudio: true, speakReplies: true, voiceRecorded: false })).rejects.toThrow("Grave a voz");
  });
});

describe("ligar e desligar o agente", () => {
  const cap = CATALOG.agent_enabled;

  it("preview, resumo e sinal de envio", () => {
    expect(cap.preview({ enabled: true }, { enabled: false })).toEqual({ enabled: false });
    expect(cap.summarize({ enabled: true }, { enabled: false })).toBe("Agente para de responder aos clientes");
    expect(cap.sendsToContacts!({ enabled: false }, { enabled: true })).toBe(true);
    expect(cap.sendsToContacts!({ enabled: true }, { enabled: false })).toBe(false);
  });

  it("write usa o núcleo com tenantId; agente de outra conta não é achado", async () => {
    await cap.write(actor, { enabled: false });
    expect(m.setAgentEnabledCore).toHaveBeenCalledWith("t1", m.agent, false, expect.anything());
    m.getAgentOwned.mockResolvedValue(null);
    await expect(cap.write({ ...actor, tenantId: "t2" }, { enabled: false })).rejects.toThrow("Agente não encontrado");
    expect(m.getAgentOwned).toHaveBeenLastCalledWith("t2", "a1");
  });
});
