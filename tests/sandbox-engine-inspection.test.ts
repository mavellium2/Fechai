import { beforeEach, describe, expect, it, vi } from "vitest";
const db = vi.hoisted(() => ({ conversation: { findFirst: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() }, agent: { findFirst: vi.fn() }, tenantAction: { findMany: vi.fn() } }));
const m = vi.hoisted(() => ({ append: vi.fn(), history: vi.fn(), search: vi.fn(), query: vi.fn(), embed: vi.fn(), complete: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/modules/billing/usage", () => ({ getUsageSummary: async () => ({ atLimit: false }) }));
vi.mock("@/modules/agent-engine/conversation", () => ({ appendMessage: m.append, getRecentMessages: m.history }));
vi.mock("@/modules/knowledge-base/embeddings", () => ({ embedQuery: m.query, embedTexts: m.embed }));
vi.mock("@/modules/knowledge-base/repository", () => ({ searchSimilarChunks: m.search }));
vi.mock("@/modules/agent-engine/variables", async original => ({ ...await original<typeof import("@/modules/agent-engine/variables")>(), loadConversationVariables: async () => ({}), loadEditedVariableKeys: async () => [] }));
vi.mock("@/modules/ai/usage", () => ({ recordUsage: async () => {} }));
vi.mock("@/modules/ai", () => ({ isAiError: () => false, createProvider: () => ({ provider: "fake", model: "fake", complete: m.complete }), getUsableChain: async () => [{ model: { provider: "fake", id: "fake" }, credentialId: null }], resolveSecret: async () => "test", markCredentialOk: vi.fn(), markCredentialCooldown: vi.fn(), getCooldownMinutes: () => 5 }));
import { runAgentTurn } from "@/modules/agent-engine/orchestrator";
const base = { tenantId: "tenant", agentId: "agent", conversationId: "test-conversation", leadId: "test-lead", userMessage: "Sábado?", skipUsageCheck: true, skipEnabledCheck: true, dryRunScheduling: true, inspect: true };
it("a data simulada só funciona em conversa de teste e em modo de simulação", async () => {
  const dated = { ...base, inspect: false, simulationDate: "2029-12-22" };
  db.conversation.findFirst.mockResolvedValueOnce(null);
  await expect(runAgentTurn(dated)).rejects.toThrow("Sandbox context");
  await expect(runAgentTurn({ ...dated, dryRunScheduling: false })).rejects.toThrow("Sandbox context");
  expect(m.append).not.toHaveBeenCalled();
});
it("aplica o calendário local e os limites do recesso na data simulada", async () => {
  db.tenantAction.findMany.mockResolvedValue([
    { key: "schedule_meeting", enabled: true, config: { timezone: "America/Manaus", recognizeExisting: false } },
    { key: "recesses", enabled: false, config: { revision: crypto.randomUUID(), items: [{
      id: crypto.randomUUID(), name: "Férias", start: "2029-12-22", end: "2029-12-26",
      canceled: false, message: "", instructions: "Anote o pedido", mode: "pause",
    }] } },
  ]);
  await runAgentTurn({ ...base, simulationDate: "2029-12-26", simulationTime: "17:35" });
  await runAgentTurn({ ...base, simulationDate: "2029-12-27" });
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date("2029-12-10T15:20:00Z"));
    await runAgentTurn({ ...base, inspect: false, dryRunScheduling: false });
  } finally {
    vi.useRealTimers();
  }
  const [[during, blocked], [after, normal], [live, liveTools]] = m.complete.mock.calls;
  expect(live[0].content).toContain("10/12/2029, 11:20");
  expect(live[0].content).not.toContain("Simulação de atendimento");
  expect(live[0].content).not.toContain("Anote o pedido");
  expect(liveTools).toContainEqual(expect.objectContaining({ name: "schedule_meeting" }));
  expect(during[0].content).toContain("26/12/2029, 17:35");
  expect(during[0].content).toContain("Simulação de atendimento");
  expect(during[0].content).toContain("Anote o pedido");
  expect(after[0].content).not.toContain("Anote o pedido");
  expect(blocked).not.toContainEqual(expect.objectContaining({ name: "schedule_meeting" }));
  expect(normal).toContainEqual(expect.objectContaining({ name: "schedule_meeting" }));
});
const draft = { documentId: "edited-doc", title: "Horários", content: "Sábado fechado.", baseTitle: "Horários", baseContent: "Sábado aberto." };
beforeEach(() => { vi.clearAllMocks(); db.conversation.updateMany.mockResolvedValue({ count: 1 }); db.conversation.findFirst.mockResolvedValue({ id: base.conversationId }); db.conversation.findUnique.mockResolvedValue({ agentPaused: false }); db.agent.findFirst.mockResolvedValue({ id: "agent", enabled: true, systemPrompt: "Persona salva", speakReplies: false }); db.tenantAction.findMany.mockResolvedValue([]); m.append.mockResolvedValue({ id: "message" }); m.history.mockResolvedValue([{ role: "user", content: "Sábado?", createdAt: new Date() }]); m.query.mockResolvedValue([1, 0]); m.embed.mockResolvedValue([[1, 0]]); m.search.mockResolvedValue([{ documentId: "other-doc", title: "Endereço", content: "Rua A", distance: 0.8 }]); m.complete.mockResolvedValue({ content: "Sábado fechado", toolCalls: [] }); });
describe("motor do sandbox", () => {
  it("inspeção e rascunhos não alcançam conversa real nem registram mensagem", async () => { db.conversation.findFirst.mockResolvedValue(null); await expect(runAgentTurn({ ...base, sandboxDraft: draft })).rejects.toThrow("Sandbox context required"); expect(m.append).not.toHaveBeenCalled(); expect(m.complete).not.toHaveBeenCalled(); expect(db.conversation.findFirst).toHaveBeenCalledWith({ where: { id: base.conversationId, tenantId: "tenant", isTest: true, leadId: "test-lead" }, select: { id: true } }); });
  it("substitui o documento só no contexto, devolvendo fontes reais e mantendo outros documentos", async () => { const result = await runAgentTurn({ ...base, sandboxDraft: draft }); expect(m.search).toHaveBeenCalledWith("tenant", "agent", [1, 0], 4, "edited-doc"); expect(result.inspection?.sources).toEqual([{ documentId: "edited-doc", title: "Horários", content: "Sábado fechado.", draft: true }, { documentId: "other-doc", title: "Endereço", content: "Rua A" }]); const prompt = m.complete.mock.calls[0][0][0].content; expect(prompt).toContain("Sábado fechado."); expect(prompt).not.toContain("Sábado aberto."); expect(result.inspection?.instructions).toBe("Persona salva"); });
  it("compara com o histórico explícito, sem herdar a resposta anterior", async () => { const history = [{ role: "user" as const, content: "Quero uma consulta" }, { role: "assistant" as const, content: "Qual dia?" }]; await runAgentTurn({ ...base, historyOverride: history }); expect(m.history).not.toHaveBeenCalled(); expect(m.complete.mock.calls[0][0].slice(1).map((x: { role: string; content: string }) => ({ role: x.role, content: x.content }))).toEqual([...history, { role: "user", content: "Sábado?" }]); });
  it("falha de embedding no rascunho não segue com base publicada nem chama o modelo", async () => { m.embed.mockResolvedValue(null); await expect(runAgentTurn({ ...base, sandboxDraft: draft })).rejects.toThrow(); expect(m.complete).not.toHaveBeenCalled(); });
  it("canais normais não recebem inspeção", async () => { const result = await runAgentTurn({ ...base, inspect: false }); expect(result.inspection).toBeUndefined(); expect(db.conversation.findFirst).not.toHaveBeenCalled(); });
});
