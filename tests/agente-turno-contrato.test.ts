import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ToolContext } from "@/modules/agent-engine/tools";

/**
 * Contrato do turno do agente visto de fora: quem cala, quem escala para a
 * equipe, o que chega ao modelo e o que nunca se repete depois de uma ação.
 */

const db = vi.hoisted(() => ({
  conversation: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  message: { findFirst: vi.fn() },
  agent: { findFirst: vi.fn() },
  tenantAction: { findMany: vi.fn() },
}));
const m = vi.hoisted(() => ({
  append: vi.fn(), history: vi.fn(), usage: vi.fn(), complete: vi.fn(), chain: vi.fn(), configured: vi.fn(),
  schemas: vi.fn(), handler: vi.fn(), stage: vi.fn(), keyword: vi.fn(), campaign: vi.fn(), campaignAgent: vi.fn(),
  variables: vi.fn(), autoReturn: vi.fn(), appointments: vi.fn(), cooldown: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/modules/business-profile/service", () => ({ getBusinessFacts: async () => ({ address: null, services: [], payment: [], insurances: [], businessHours: {} }) }));
vi.mock("@/modules/billing/usage", () => ({ getUsageSummary: m.usage }));
vi.mock("@/modules/crm/conversation", () => ({ appendMessage: m.append, getRecentMessages: m.history }));
vi.mock("@/modules/agent-engine/tools", () => ({ getToolSchemas: m.schemas, runToolHandler: m.handler }));
vi.mock("@/modules/agent-engine/scheduling-tools", () => ({ leadAppointmentsContext: m.appointments }));
vi.mock("@/modules/crm/handoff-notice", () => ({ autoReturnTurnInstruction: m.autoReturn }));
vi.mock("@/modules/crm/variables", async (original) => ({
  ...await original<typeof import("@/modules/crm/variables")>(),
  loadConversationVariables: m.variables, loadEditedVariableKeys: async () => [],
}));
vi.mock("@/modules/crm/automatic-stage", () => ({ moveLeadToStage: m.stage }));
vi.mock("@/modules/campaigns/active", () => ({ findLeadCampaign: m.campaign }));
vi.mock("@/modules/campaigns/agent-routing", () => ({ campaignAgentFor: m.campaignAgent }));
vi.mock("@/modules/campaigns/attribution", () => ({ attributeByKeyword: m.keyword }));
vi.mock("@/modules/agent-engine/campaign-tools", () => ({
  campaignHandoffSchema: { name: "campaign_handoff" }, sendCampaignMediaSchema: (ids: string[]) => ({ name: "send_campaign_media", ids }),
}));
vi.mock("@/modules/knowledge-base/embeddings", () => ({ embedQuery: async () => [1], embedTexts: vi.fn() }));
vi.mock("@/modules/knowledge-base/repository", () => ({
  searchSimilarChunks: async () => [{ content: "TRECHO-BASE", distance: 0.1, documentId: "d", title: "t" }],
}));
vi.mock("@/modules/ai/usage", () => ({ recordUsage: async () => {} }));
vi.mock("@/modules/ai", async () => {
  const real = await vi.importActual<typeof import("@/modules/ai/types")>("@/modules/ai/types");
  return {
    AiError: real.AiError, isAiError: real.isAiError,
    createProvider: (model: { id: string }) => ({ provider: "fake", isConfigured: m.configured, complete: (...args: unknown[]) => m.complete(model.id, ...args) }),
    getUsableChain: m.chain, resolveSecret: async () => "chave", getCooldownMinutes: async () => 5,
    markCredentialOk: async () => {}, markCredentialCooldown: m.cooldown,
  };
});

import { AiError } from "@/modules/ai/types";
import { parseCampaignRules } from "@/modules/campaigns/rules";
import { runAgentTurn } from "@/modules/agent-engine/orchestrator";

const say = (content: string) => ({ content, toolCalls: [], usage: {} });
const callTools = (...names: string[]) => ({ content: "", toolCalls: names.map((name, i) => ({ id: `c${i}`, name, arguments: {} })), usage: {} });
const step = (id: string, credentialId: string | null = null) => ({ model: { provider: "fake", id }, credentialId, credentialLabel: null });
const fail = (code: ConstructorParameters<typeof AiError>[0]) => new AiError(code, "falhou", { provider: "openai", model: "x" });
const turn = (over: Partial<Parameters<typeof runAgentTurn>[0]> = {}) =>
  runAgentTurn({ tenantId: "conta", conversationId: "conv", leadId: "lead", userMessage: "oi", ...over });
const escalated = () => db.conversation.update.mock.calls.some(([arg]) => arg.data.needsHuman === true);
const assistantSaid = () => m.append.mock.calls.filter((call) => call[1] === "assistant").map((call) => call[2]);

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  db.conversation.findUnique.mockResolvedValue({ agentPaused: false, isTest: false });
  db.conversation.update.mockResolvedValue({});
  db.conversation.updateMany.mockResolvedValue({ count: 1 });
  db.agent.findFirst.mockResolvedValue({ id: "agente", enabled: true, systemPrompt: "PERSONA", speakReplies: false, voiceId: null, voicePrompt: "", variableDefinitions: [] });
  db.tenantAction.findMany.mockResolvedValue([]);
  m.append.mockResolvedValue({ id: "msg", createdAt: new Date("2026-12-01T12:00:00Z") });
  m.history.mockResolvedValue([{ role: "user", content: "oi", createdAt: new Date() }]);
  m.usage.mockResolvedValue({ atLimit: false });
  m.chain.mockResolvedValue([step("principal")]);
  m.configured.mockReturnValue(true);
  m.schemas.mockReturnValue([{ name: "register_lead" }, { name: "reschedule_meeting" }, { name: "list_available_slots" }]);
  m.handler.mockResolvedValue("feito");
  m.campaign.mockResolvedValue(null);
  m.campaignAgent.mockResolvedValue(null);
  m.variables.mockResolvedValue({});
  m.autoReturn.mockResolvedValue("");
  m.appointments.mockResolvedValue("");
  m.cooldown.mockResolvedValue(undefined);
  m.complete.mockResolvedValue(say("Olá!"));
});

describe("quem cala o agente", () => {
  it("registra a mensagem e atribui a campanha mesmo com a equipe no comando", async () => {
    db.conversation.findUnique.mockResolvedValue({ agentPaused: true, isTest: false });
    expect(await turn()).toEqual({ reply: "", toolsUsed: [], status: "human_handling" });
    expect(m.append).toHaveBeenCalledOnce();
    expect(m.keyword).toHaveBeenCalledOnce();
    expect(m.usage).not.toHaveBeenCalled();
    expect(escalated()).toBe(false);
  });

  it("cota esgotada escala e nem resolve o agente; o sandbox pula a cota", async () => {
    m.usage.mockResolvedValue({ atLimit: true });
    expect((await turn()).status).toBe("limit_reached");
    expect(escalated()).toBe(true);
    expect(m.stage).toHaveBeenCalledWith("conta", "lead", "waiting_human", "system", expect.objectContaining({ reason: "handoff", key: "msg" }));
    expect(db.agent.findFirst).not.toHaveBeenCalled();
    expect((await turn({ skipUsageCheck: true })).status).toBe("ok");
  });

  it("mensagem pendente que mudou não é retomada", async () => {
    db.message.findFirst.mockResolvedValue({ content: "outra coisa" });
    await expect(turn({ existingUserMessageId: "m1" })).rejects.toThrow("Mensagem pendente mudou");
    expect(m.complete).not.toHaveBeenCalled();
  });

  it("conversa de teste e simulação não mexem no CRM", async () => {
    m.usage.mockResolvedValue({ atLimit: true });
    db.conversation.findUnique.mockResolvedValue({ agentPaused: false, isTest: true });
    await turn();
    await turn({ skipUsageCheck: true, dryRunScheduling: true });
    expect(m.stage).not.toHaveBeenCalled();
  });
});

describe("falhas do provedor", () => {
  it("cota do provedor: silêncio para o cliente, equipe avisada e credencial de molho", async () => {
    m.chain.mockResolvedValue([step("principal", "cred")]);
    m.complete.mockRejectedValue(fail("quota_exceeded"));
    expect(await turn()).toMatchObject({ reply: "", status: "limit_reached" });
    expect(assistantSaid()).toEqual([]);
    expect(escalated()).toBe(true);
    expect(m.cooldown).toHaveBeenCalledWith("cred", 5, "quota_exceeded");
  });

  it("limite de requisições responde sem escalar; credencial inválida escala", async () => {
    m.complete.mockRejectedValue(fail("rate_limit"));
    expect((await turn()).reply).not.toBe("");
    expect(escalated()).toBe(false);
    m.complete.mockRejectedValue(fail("auth"));
    expect((await turn()).reply).not.toBe("");
    expect(escalated()).toBe(true);
  });

  it("erro que não é do provedor sobe para quem chamou", async () => {
    m.complete.mockRejectedValue(new Error("bug"));
    await expect(turn()).rejects.toThrow("bug");
    expect(assistantSaid()).toEqual([]);
  });

  it("o modelo que falhou não volta no mesmo turno", async () => {
    m.chain.mockResolvedValue([step("principal"), step("reserva")]);
    m.complete.mockRejectedValueOnce(fail("provider")).mockResolvedValueOnce(callTools("register_lead")).mockResolvedValueOnce(say("Pronto"));
    expect((await turn()).reply).toBe("Pronto");
    expect(m.complete.mock.calls.map(([id]) => id)).toEqual(["principal", "reserva", "reserva"]);
  });
});

describe("ferramentas", () => {
  it("ferramenta fora da lista não executa, e o modelo é avisado", async () => {
    m.complete.mockResolvedValueOnce(callTools("delete_everything")).mockResolvedValueOnce(say("Certo"));
    expect((await turn()).toolsUsed).toEqual([]);
    expect(m.handler).not.toHaveBeenCalled();
    expect(JSON.stringify(m.complete.mock.calls[1][1])).toContain("Ação não habilitada para este agente.");
  });

  it("comando escrito em texto depois de uma ação é refeito sem ferramentas", async () => {
    m.complete.mockResolvedValueOnce(callTools("register_lead")).mockResolvedValueOnce(say("<tool_call>x</tool_call>")).mockResolvedValueOnce(say("Anotado."));
    expect((await turn()).reply).toBe("Anotado.");
    expect(m.complete.mock.calls[2][2]).toEqual([]);
    expect(m.handler).toHaveBeenCalledOnce();
  });

  it("se insistir na ação depois disso, passa para a equipe sem executar", async () => {
    m.complete.mockResolvedValueOnce(callTools("register_lead")).mockResolvedValueOnce(say("<tool_call>x</tool_call>")).mockResolvedValueOnce(callTools("register_lead"));
    expect((await turn()).reply).toContain("equipe");
    expect(m.handler).toHaveBeenCalledOnce();
    expect(escalated()).toBe(true);
  });

  it("recuperando a agenda, só ferramentas de agenda rodam", async () => {
    m.complete.mockResolvedValueOnce(say("<tool_call>reschedule_meeting</tool_call>")).mockResolvedValueOnce(callTools("register_lead"));
    expect((await turn()).reply).toContain("equipe");
    expect(m.handler).not.toHaveBeenCalled();
  });

  it("recuperação confirmada responde com o horário provado pela agenda", async () => {
    m.handler.mockImplementation(async (_name: string, ctx: ToolContext) => { ctx.rescheduleConfirmed = "02/12 às 10:00"; return "ok"; });
    m.complete.mockResolvedValueOnce(say("<tool_call>reschedule_meeting</tool_call>")).mockResolvedValueOnce(callTools("reschedule_meeting", "list_available_slots"));
    expect((await turn()).reply).toBe("Seu horário está confirmado para 02/12 às 10:00.");
    expect(m.handler).toHaveBeenCalledOnce();
  });

  it("remarcação sem prova vai para a equipe; a simulação responde normalmente", async () => {
    const script = () => m.complete.mockResolvedValueOnce(callTools("reschedule_meeting")).mockResolvedValueOnce(say("Remarcado!"));
    script();
    expect((await turn()).reply).toContain("A equipe precisa conferir");
    expect(assistantSaid().join()).not.toContain("Remarcado");
    script();
    expect((await turn({ dryRunScheduling: true })).reply).toBe("Remarcado!");
  });

  it("falha do provedor depois da remarcação sem prova também vai para a equipe", async () => {
    m.complete.mockResolvedValueOnce(callTools("reschedule_meeting")).mockRejectedValueOnce(fail("rate_limit"));
    expect((await turn()).reply).toContain("A equipe precisa conferir");
  });

  it("não promete a equipe se não conseguiu marcar a conversa", async () => {
    db.conversation.update.mockRejectedValue(new Error("banco fora"));
    m.complete.mockResolvedValue(say("<tool_call>x</tool_call>"));
    await expect(turn()).rejects.toThrow("banco fora");
    expect(assistantSaid()).toEqual([]);
  });
});

describe("resposta", () => {
  it("troca variável aprendida no turno, remove a desconhecida e nunca sai vazia", async () => {
    m.variables.mockResolvedValueOnce({}).mockResolvedValue({ nome: "Ana" });
    m.complete.mockResolvedValue(say("Oi {{nome}}"));
    expect((await turn()).reply).toBe("Oi Ana");
    m.complete.mockResolvedValue(say(""));
    expect((await turn()).reply).toBe("Certo!");
  });

  it("devolve a mídia da campanha e move o lead para a IA", async () => {
    const media = [{ assetId: "a", url: "u", kind: "image", name: "n", mime: "image/png" }];
    m.handler.mockImplementation(async (_name: string, ctx: ToolContext) => { ctx.outgoingMedia = media as ToolContext["outgoingMedia"]; return "ok"; });
    m.complete.mockResolvedValueOnce(callTools("register_lead")).mockResolvedValueOnce(say("Veja"));
    expect(await turn()).toEqual({ reply: "Veja", toolsUsed: ["register_lead"], status: "ok", replyMessageId: "msg", media });
    expect(m.stage).toHaveBeenLastCalledWith("conta", "lead", "ai", "ai", expect.objectContaining({ reason: "agent_reply", key: "msg" }));
  });
});

describe("contexto do turno", () => {
  const campaign = (outside = "handoff") => ({
    campaign: { id: "c", name: "CAMPANHA-X", objective: null, description: null, timezone: "America/Sao_Paulo", startsAt: null, endsAt: null, agentId: "ag-camp", baseAgentId: "ag-base" },
    rules: parseCampaignRules({ dates: ["2026-12-18"], times: ["09:00"], outside }),
    assets: [{ id: "novo" }, { id: "enviado" }], sentAssetIds: ["enviado"],
  });

  it("o prompt mantém a ordem: persona, datas, agenda, campanha, consultas, retorno, base e proteção", async () => {
    db.tenantAction.findMany.mockResolvedValue([{ key: "schedule_meeting", enabled: true, config: { recognizeExisting: true } }]);
    m.campaign.mockResolvedValue(campaign());
    m.appointments.mockResolvedValue("CONSULTAS-DO-LEAD");
    m.autoReturn.mockResolvedValue("RETORNO-AUTOMATICO");
    await turn();
    const { INJECTION_GUARD } = await import("@/modules/agent-engine/injection-guard");
    const prompt: string = m.complete.mock.calls[0][1][0].content;
    const positions = ["PERSONA", "CAMPANHA-X", "CONSULTAS-DO-LEAD", "RETORNO-AUTOMATICO", "TRECHO-BASE", INJECTION_GUARD].map((text) => prompt.indexOf(text));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(prompt.endsWith(INJECTION_GUARD)).toBe(true);
  });

  it("campanha: usa o agente dela, grava o de sempre e só oferece arquivo não enviado", async () => {
    m.campaign.mockResolvedValue(campaign());
    m.campaignAgent.mockResolvedValue("ag-camp");
    await turn({ agentId: "ag-atual" });
    expect(db.agent.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: "ag-camp" }) }));
    expect(db.conversation.updateMany).toHaveBeenCalledWith({ where: { tenantId: "conta", id: "conv", agentId: null }, data: { agentId: "ag-base" } });
    expect(m.complete.mock.calls[0][2]).toEqual(expect.arrayContaining([{ name: "send_campaign_media", ids: ["novo"] }, { name: "campaign_handoff" }]));
  });

  it("o chat de teste não troca de agente, e campanha ilegível não derruba o turno", async () => {
    db.conversation.findUnique.mockResolvedValue({ agentPaused: false, isTest: true });
    m.campaign.mockRejectedValue(new Error("banco fora"));
    m.handler.mockImplementation(async (_name: string, ctx: ToolContext) => String(ctx.campaign));
    m.complete.mockResolvedValueOnce(callTools("register_lead")).mockResolvedValueOnce(say("ok"));
    expect((await turn()).status).toBe("ok");
    expect(m.campaignAgent).not.toHaveBeenCalled();
    // `undefined` (não lida) é diferente de `null` (sem campanha): a ferramenta tenta ler de novo.
    expect(JSON.stringify(m.complete.mock.calls[1][1])).toContain('"content":"undefined"');
  });

  it("comando interno antigo do agente não volta para o modelo", async () => {
    m.history.mockResolvedValue([
      { role: "assistant", content: "<tool_call>velho</tool_call>", createdAt: new Date() }, { role: "user", content: "oi", createdAt: new Date() },
    ]);
    await turn();
    expect(m.complete.mock.calls[0][1].slice(1).map((message: { content: string }) => message.content)).toEqual(expect.not.arrayContaining(["<tool_call>velho</tool_call>"]));
  });
});
