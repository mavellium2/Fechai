import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  agent: null as Record<string, unknown> | null,
  getAgentOwned: vi.fn(),
  upsert: vi.fn(),
  findUnique: vi.fn(),
  getScheduleConfig: vi.fn(),
  saveScheduleConfig: vi.fn(),
  setActionEnabledCore: vi.fn(),
  applyPersonaAnswers: vi.fn(),
  recordChange: vi.fn(),
  getBusinessFacts: vi.fn(),
  saveBusinessFacts: vi.fn(),
  agentsReadingProfile: vi.fn(),
  getProfile: vi.fn(),
  setProfileField: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: { tenantAction: { findUnique: m.findUnique, upsert: m.upsert } } }));
vi.mock("@/lib/protected-log", () => ({ logProtectedFailure: vi.fn() }));
vi.mock("@/modules/agents/manage", () => ({ getAgentOwned: m.getAgentOwned, getFollowUpConfig: vi.fn(), saveFollowUpConfig: vi.fn() }));
vi.mock("@/modules/crm/handoff", () => ({ getHandoffConfig: vi.fn(), saveHandoffConfig: vi.fn() }));
vi.mock("@/modules/agents/agent-settings", () => ({
  setActionEnabledCore: m.setActionEnabledCore, setAgentEnabledCore: vi.fn(), setAgentBehaviorCore: vi.fn(),
}));
vi.mock("@/modules/scheduling/repository", () => ({ getScheduleConfig: m.getScheduleConfig, saveScheduleConfig: m.saveScheduleConfig }));
vi.mock("@/modules/agent-engine/persona-apply", async (orig) => ({
  ...(await orig<typeof import("@/modules/agent-engine/persona-apply")>()),
  applyPersonaAnswers: m.applyPersonaAnswers,
}));
vi.mock("@/modules/business-profile/service", () => ({
  getBusinessFacts: m.getBusinessFacts, saveBusinessFacts: m.saveBusinessFacts, agentsReadingProfile: m.agentsReadingProfile,
}));
vi.mock("@/modules/agent-profile/service", () => ({ getProfile: m.getProfile, setProfileField: m.setProfileField }));
vi.mock("@/modules/audit/log", () => ({ recordChange: m.recordChange }));

import { CATALOG } from "@/modules/agent-assistant/catalog";
import { parseScheduleConfig } from "@/modules/scheduling/config";
import { replaceBusinessBlock, renderBusinessBlock, parseBusinessInfo } from "@/modules/business-profile/business-info-text";
import { impactNote } from "@/modules/agent-assistant/capabilities/shared";
import type { Actor } from "@/modules/agent-assistant/types";

const brl = (text: string) => text.replace(/\u00a0/g, " ");
const actor: Actor = { tenantId: "t1", userId: "u1", agentId: "a1" };

beforeEach(() => {
  vi.clearAllMocks();
  m.agent = { id: "a1", name: "Aurora", personaDraft: null, systemPrompt: "" };
  m.getAgentOwned.mockImplementation(async () => m.agent);
  m.setActionEnabledCore.mockResolvedValue({ ok: true });
  m.applyPersonaAnswers.mockResolvedValue({ ok: true });
  m.getScheduleConfig.mockResolvedValue(parseScheduleConfig({}));
  m.findUnique.mockResolvedValue(null);
  m.getBusinessFacts.mockResolvedValue(emptyFacts());
  m.saveBusinessFacts.mockResolvedValue({ ok: true });
  m.agentsReadingProfile.mockResolvedValue([{ id: "a1", name: "Aurora" }]);
  m.getProfile.mockResolvedValue({ values: {} });
  m.setProfileField.mockResolvedValue({ ok: true });
});

function emptyFacts() {
  return { address: null, services: [], payment: [], insurances: [], businessHours: {} } as Record<string, unknown>;
}

describe("schedule", () => {
  const cap = CATALOG.schedule;

  it("schema estrito: horário inválido, duração fora da faixa e chave extra", () => {
    expect(cap.schema.safeParse({ hours: { seg: [{ open: "25:00", close: "18:00" }] } }).success).toBe(false);
    expect(cap.schema.safeParse({ hours: { seg: [{ open: "08:00", close: "18:00" }] } }).success).toBe(true);
    expect(cap.schema.safeParse({ durationMinutes: 2 }).success).toBe(false);
    expect(cap.schema.safeParse({ minNoticeHours: 200 }).success).toBe(false);
    expect(cap.schema.safeParse({ hours: { feriado: [] } }).success).toBe(false);
    expect(cap.schema.safeParse({}).success).toBe(false);
  });

  it("preview é puro: muda só os dias pedidos", () => {
    const current = { enabled: false, hours: { seg: [{ open: "09:00", close: "18:00" }], sab: [] }, durationMinutes: 30, minNoticeHours: 2 };
    const frozen = JSON.stringify(current);
    const after = cap.preview(current, cap.schema.parse({ hours: { sab: [{ open: "08:00", close: "12:00" }] }, minNoticeHours: 4 })) as Record<string, unknown>;
    expect(JSON.stringify(current)).toBe(frozen);
    expect(after.hours).toEqual({ seg: [{ open: "09:00", close: "18:00" }], sab: [{ open: "08:00", close: "12:00" }] });
    expect(after.minNoticeHours).toBe(4);
    expect(cap.summarize(current, after as never)).toBe("Agenda: sábado 08:00–12:00; antecedência mínima de 4h");
  });

  it("write grava a grade pela função da agenda, com tenantId, derivando dias e expediente", async () => {
    const state = {
      enabled: false, durationMinutes: 45, minNoticeHours: 3,
      hours: { seg: [{ open: "08:00", close: "12:00" }, { open: "14:00", close: "18:00" }], ter: [{ open: "08:00", close: "12:00" }] },
    };
    await cap.write(actor, state as never);
    expect(m.saveScheduleConfig).toHaveBeenCalledWith("t1", "a1", expect.objectContaining({
      workdays: [1, 2], startTime: "08:00", endTime: "18:00", durationMinutes: 45, minNoticeHours: 3, breaks: [],
      // Lembretes não são tocados.
      reminderEnabled: false,
    }));
    const saved = m.saveScheduleConfig.mock.calls[0]![2];
    expect(saved.weeklyAvailability[1]).toEqual([{ start: 480, end: 720 }, { start: 840, end: 1080 }]);
    expect(saved.weeklyAvailability[0]).toEqual([]);
    expect(m.recordChange).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "t1", meta: expect.objectContaining({ via: "assistant", capability: "schedule" }) }));
    expect(m.setActionEnabledCore).not.toHaveBeenCalled();
    // O horário da empresa vai para o Perfil (uma faixa por dia, do primeiro início ao último fim).
    expect(m.saveBusinessFacts).toHaveBeenCalledWith("t1", { businessHours: { seg: { open: "08:00", close: "18:00" }, ter: { open: "08:00", close: "12:00" } } }, "assistente");
  });

  it("só duração e antecedência: não mexe no Perfil quando o horário não mudou", async () => {
    m.getBusinessFacts.mockResolvedValue({ ...emptyFacts(), businessHours: { seg: { open: "08:00", close: "12:00" } } });
    await cap.write(actor, { enabled: false, durationMinutes: 45, minNoticeHours: 3, hours: { seg: [{ open: "08:00", close: "12:00" }] } } as never);
    expect(m.saveBusinessFacts).not.toHaveBeenCalled();
    expect(m.saveScheduleConfig).toHaveBeenCalled();
  });

  it("erro do Perfil interrompe a gravação antes de tocar na agenda do agente", async () => {
    m.saveBusinessFacts.mockResolvedValue({ ok: false, error: "Horário inválido." });
    await expect(cap.write(actor, { hours: { seg: [{ open: "08:00", close: "12:00" }] }, durationMinutes: 30, minNoticeHours: 2 } as never)).rejects.toThrow("Horário inválido.");
    expect(m.saveScheduleConfig).not.toHaveBeenCalled();
  });

  it("read: o Perfil manda; se a agenda do agente tem o mesmo expediente, mostra a grade (com pausa)", async () => {
    m.getScheduleConfig.mockResolvedValue({ ...parseScheduleConfig({}), weeklyAvailability: [[], [{ start: 480, end: 720 }, { start: 840, end: 1080 }], [], [], [], [], []] });
    m.getBusinessFacts.mockResolvedValue({ ...emptyFacts(), businessHours: { seg: { open: "08:00", close: "18:00" } } });
    const same = (await cap.read("t1", "a1")) as { hours: Record<string, unknown> };
    expect(same.hours.seg).toEqual([{ open: "08:00", close: "12:00" }, { open: "14:00", close: "18:00" }]);
    m.getBusinessFacts.mockResolvedValue({ ...emptyFacts(), businessHours: { seg: { open: "09:00", close: "17:00" }, sab: { open: "08:00", close: "12:00" } } });
    const other = (await cap.read("t1", "a1")) as { hours: Record<string, unknown> };
    expect(other.hours.seg).toEqual([{ open: "09:00", close: "17:00" }]);
    expect(other.hours.sab).toEqual([{ open: "08:00", close: "12:00" }]);
    expect(other.hours.ter).toEqual([]);
  });

  it("desfazer restaura Perfil e agenda do agente", async () => {
    const before = { enabled: false, durationMinutes: 30, minNoticeHours: 2, hours: { seg: [{ open: "09:00", close: "17:00" }] } };
    m.getBusinessFacts.mockResolvedValue({ ...emptyFacts(), businessHours: { seg: { open: "08:00", close: "12:00" } } });
    await cap.write(actor, before as never);
    expect(m.saveBusinessFacts).toHaveBeenCalledWith("t1", { businessHours: { seg: { open: "09:00", close: "17:00" } } }, "assistente");
    expect(m.saveScheduleConfig.mock.calls[0]![2]).toEqual(expect.objectContaining({ durationMinutes: 30, minNoticeHours: 2, startTime: "09:00", endTime: "17:00" }));
  });

  it("aviso de impacto: só com mais de um agente e só quando o horário muda", async () => {
    const a = { enabled: false, durationMinutes: 30, minNoticeHours: 2, hours: { seg: [{ open: "09:00", close: "17:00" }] } };
    const b = { ...a, hours: { seg: [{ open: "08:00", close: "17:00" }] } };
    expect(cap.scope).toBe("account");
    m.agentsReadingProfile.mockResolvedValue([{ id: "a1", name: "Aurora" }, { id: "a2", name: "Bia" }]);
    expect(await cap.impact!("t1", a as never, b as never)).toHaveLength(2);
    expect(m.agentsReadingProfile).toHaveBeenCalledWith("t1");
    expect(await cap.impact!("t1", a as never, { ...a, durationMinutes: 45 } as never)).toEqual([]);
  });

  it("write recusa período invertido e liga o agendamento pelo núcleo de ações", async () => {
    await expect(cap.write(actor, { hours: { seg: [{ open: "18:00", close: "08:00" }] }, durationMinutes: 30, minNoticeHours: 2 } as never)).rejects.toThrow(/Horários inválidos/);
    expect(m.saveScheduleConfig).not.toHaveBeenCalled();
    await cap.write(actor, { enabled: true, hours: {}, durationMinutes: 30, minNoticeHours: 2 } as never);
    expect(m.setActionEnabledCore).toHaveBeenCalledWith("t1", m.agent, "schedule_meeting", true, expect.anything());
  });

  it("read converte o formato antigo (dias + início/fim) para a grade", async () => {
    m.getScheduleConfig.mockResolvedValue(parseScheduleConfig({ workdays: [1], startTime: "09:00", endTime: "17:00" }));
    const state = (await cap.read("t1", "a1")) as { hours: Record<string, unknown> };
    expect(state.hours.seg).toEqual([{ open: "09:00", close: "17:00" }]);
    expect(state.hours.dom).toEqual([]);
    expect(m.getScheduleConfig).toHaveBeenCalledWith("a1", "t1");
  });
});

describe("business_info", () => {
  const cap = CATALOG.business_info;

  it("schema estrito: preço em centavos inteiros, regra de preço fechada", () => {
    expect(cap.schema.safeParse({ services: [{ name: "Limpeza", priceCents: 15000 }] }).success).toBe(true);
    expect(cap.schema.safeParse({ services: [{ name: "Limpeza", priceCents: 150.5 }] }).success).toBe(false);
    expect(cap.schema.safeParse({ services: [{ name: "Limpeza", priceCents: -1 }] }).success).toBe(false);
    expect(cap.schema.safeParse({ canQuotePrice: "talvez" }).success).toBe(false);
    expect(cap.schema.safeParse({ preco: 1 }).success).toBe(false);
  });

  it("preview preserva o resto e normaliza preço ausente para null", () => {
    const current = { address: "Rua A, 1", services: [], payment: ["Pix"], insurances: [], canQuotePrice: "" };
    const after = cap.preview(current, cap.schema.parse({ services: [{ name: "Limpeza", priceCents: 15000 }, { name: "Consulta" }] })) as Record<string, unknown>;
    expect(after.services).toEqual([{ name: "Limpeza", priceCents: 15000 }, { name: "Consulta", priceCents: null }]);
    expect(after.address).toBe("Rua A, 1");
    expect(brl(cap.summarize(current, after as never))).toBe("Informações do negócio: serviços: Limpeza R$ 150,00, Consulta");
  });

  const stateOf = (over: Record<string, unknown> = {}) => ({ address: "Rua A, 1", services: [{ name: "Limpeza", priceCents: 15000 }], payment: ["Pix"], insurances: [], canQuotePrice: "sim", ...over });

  it("write grava no Perfil da conta só o que mudou, e não em persona.offer nem na TenantAction", async () => {
    m.agent = { id: "a1", name: "Aurora", personaDraft: { offer: "Aulas experimentais" } };
    m.getBusinessFacts.mockResolvedValue({ ...emptyFacts(), address: "Rua A, 1", payment: ["Pix"] });
    m.getProfile.mockResolvedValue({ values: { canQuotePrice: "sim" } });
    await cap.write(actor, stateOf() as never);
    expect(m.saveBusinessFacts).toHaveBeenCalledTimes(1);
    expect(m.saveBusinessFacts).toHaveBeenCalledWith("t1", { services: [{ name: "Limpeza", priceCents: 15000 }] }, "assistente");
    expect(m.setProfileField).not.toHaveBeenCalled();
    expect(m.applyPersonaAnswers).not.toHaveBeenCalled();
    expect(m.upsert).not.toHaveBeenCalled();
  });

  it("regra de preço continua na ficha, gravada com a confirmação do Aplicar", async () => {
    m.getBusinessFacts.mockResolvedValue({ ...emptyFacts(), address: "Rua A, 1", services: [{ name: "Limpeza", priceCents: 15000 }], payment: ["Pix"] });
    await cap.write(actor, stateOf({ canQuotePrice: "nao" }) as never);
    expect(m.saveBusinessFacts).not.toHaveBeenCalled();
    expect(m.setProfileField).toHaveBeenCalledWith("t1", { field: "canQuotePrice", value: "nao", origin: "chat", confirmed: true });
  });

  it("erro do Perfil vira falha da aplicação", async () => {
    m.saveBusinessFacts.mockResolvedValue({ ok: false, error: "Muitos serviços." });
    await expect(cap.write(actor, stateOf() as never)).rejects.toThrow("Muitos serviços.");
  });

  it("read lê o Perfil (preço ausente = null) e a regra de preço da ficha", async () => {
    m.getBusinessFacts.mockResolvedValue({ ...emptyFacts(), address: "Rua A, 1", services: [{ name: "Limpeza", priceCents: 15000 }, { name: "Consulta" }] });
    m.getProfile.mockResolvedValue({ values: { canQuotePrice: "a_partir_de" } });
    const state = (await cap.read("t1", "a1")) as Record<string, unknown>;
    expect(state.services).toEqual([{ name: "Limpeza", priceCents: 15000 }, { name: "Consulta", priceCents: null }]);
    expect(state.canQuotePrice).toBe("a_partir_de");
    expect(m.getBusinessFacts).toHaveBeenCalledWith("t1");
  });

  it("Perfil vazio e config antiga no agente: o antes mostra a antiga e o write leva tudo ao Perfil; desfazer restaura", async () => {
    m.findUnique.mockResolvedValue({ config: { address: "Rua Velha, 9", services: [{ name: "Limpeza", priceCents: 10000 }], payment: ["Pix"], insurances: [], canQuotePrice: "nao" } });
    const legacy = (await cap.read("t1", "a1")) as Record<string, unknown>;
    expect(legacy.address).toBe("Rua Velha, 9");
    expect(legacy.canQuotePrice).toBe("nao");
    const after = cap.preview(legacy as never, { address: "Rua Nova, 1" }) as never;
    await cap.write(actor, after);
    expect(m.saveBusinessFacts).toHaveBeenCalledWith("t1", { address: "Rua Nova, 1", services: [{ name: "Limpeza", priceCents: 10000 }], payment: ["Pix"] }, "assistente");
    expect(m.upsert).not.toHaveBeenCalled();
  });

  it("aviso de impacto: lista os agentes da conta (1 ou mais) e escopo é da conta", async () => {
    expect(cap.scope).toBe("account");
    m.agentsReadingProfile.mockResolvedValue([{ id: "a1", name: "Aurora" }]);
    expect(await cap.impact!("t1", {} as never, {} as never)).toHaveLength(1);
    m.agentsReadingProfile.mockResolvedValue([{ id: "a1", name: "Aurora" }, { id: "a2", name: "Bia" }]);
    expect((await cap.impact!("t1", {} as never, {} as never)).map((a) => a.name)).toEqual(["Aurora", "Bia"]);
    expect(m.agentsReadingProfile).toHaveBeenLastCalledWith("t1");
    expect(impactNote(["Aurora"])).toBe("");
    expect(impactNote(["Aurora", "Bia"])).toBe("Isso muda para todos os agentes da conta: Aurora, Bia.");
  });

  it("sem permissão de preço o valor nem chega ao texto do agente", () => {
    const info = parseBusinessInfo({ services: [{ name: "Limpeza", priceCents: 15000 }], canQuotePrice: "nao" });
    const block = renderBusinessBlock(info);
    expect(block).toContain("Limpeza");
    expect(block).not.toContain("150");
    expect(block).toContain("Nunca informe preços");
  });

  it("o bloco é trocado sem duplicar e sem apagar o texto do cliente", () => {
    const info = parseBusinessInfo({ address: "Rua A, 1" });
    const once = replaceBusinessBlock("Texto do cliente", info);
    const twice = replaceBusinessBlock(once, { ...info, address: "Rua B, 2" });
    expect(twice.startsWith("Texto do cliente")).toBe(true);
    expect(twice.match(/Informações do negócio \(/g)).toHaveLength(1);
    expect(twice).toContain("Rua B, 2");
    expect(twice).not.toContain("Rua A, 1");
  });

  it("não grava se o agente não é da conta", async () => {
    m.getAgentOwned.mockResolvedValue(null);
    await expect(cap.write(actor, {} as never)).rejects.toThrow("Agente não encontrado.");
    expect(m.saveBusinessFacts).not.toHaveBeenCalled();
  });
});

describe("chamar a equipe no primeiro agente", () => {
  it("o chat define o motivo (groupReason) e não inventa grupo", () => {
    const cap = CATALOG.handoff_human;
    expect(cap.schema.safeParse({ groupReason: "pedirem desconto" }).success).toBe(true);
    const after = cap.preview({ enabled: true, notifyGroup: false, groupId: "", groupName: null, groupReason: "", whileWaiting: "continue" }, { groupReason: "pedirem desconto" }) as Record<string, unknown>;
    expect(after.groupId).toBe("");
    expect(after.notifyGroup).toBe(false);
  });
});
