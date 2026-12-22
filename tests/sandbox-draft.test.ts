import { beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ agent: vi.fn(), doc: vi.fn(), conversation: vi.fn(), turn: vi.fn(), reset: vi.fn() }));
vi.mock("@/lib/session", async () => (await import("./helpers/session-mock")).withPermissions({ requireTenant: async () => ({ tenantId: "tenant-1" }) }));
vi.mock("@/lib/prisma", () => ({ prisma: { agent: { findFirst: mock.agent }, knowledgeDocument: { findFirst: mock.doc } } }));
vi.mock("@/modules/crm/conversation", () => ({ getOrCreateConversation: mock.conversation, startFreshTestConversation: mock.reset }));
vi.mock("@/modules/agent-engine/orchestrator", () => ({ runAgentTurn: mock.turn }));
import { POST, DELETE } from "@/app/api/sandbox/route";
const draft = { documentId: "doc-1", title: "Horários", content: "Sábado fechado", baseTitle: "Horários", baseContent: "Sábado aberto" };
const request = (body: unknown) => new Request("http://localhost/api/sandbox", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
beforeEach(() => { vi.clearAllMocks(); mock.agent.mockResolvedValue({ id: "agent-1" }); mock.doc.mockResolvedValue({ id: "doc-1" }); mock.conversation.mockResolvedValue({ lead: { id: "lead-test" }, conversation: { id: "conversation-test" } }); mock.turn.mockResolvedValue({ reply: "Fechado", toolsUsed: [], status: "ok", inspection: { sources: [], searched: true, instructions: "Persona", tools: [] } }); });
describe("sandbox com rascunho", () => {
  it("isola o teste datado e reinicia só a conversa daquele dia", async () => {
    const sessionId = crypto.randomUUID();
    const data = { agentId: "agent-1", sessionId, simulationDate: "2028-02-29", simulationTime: "18:45" };
    const phone = `sandbox:agent-1:session:${sessionId}:date:2028-02-29:time:18:45`;
    expect((await POST(request({ ...data, message: "Oi" }))).status).toBe(200);
    expect(mock.conversation).toHaveBeenCalledWith("tenant-1", phone, "Chat de teste", { isTest: true });
    expect(mock.turn).toHaveBeenCalledWith(expect.objectContaining({ simulationDate: data.simulationDate, simulationTime: "18:45", dryRunScheduling: true }));
    expect((await POST(request({ ...data, simulationCurrentTime: "18:49", message: "E agora?" }))).status).toBe(200);
    expect(mock.conversation).toHaveBeenLastCalledWith("tenant-1", phone, "Chat de teste", { isTest: true });
    expect(mock.turn).toHaveBeenLastCalledWith(expect.objectContaining({ simulationTime: "18:49" }));
    expect((await POST(request({ ...data, simulationCurrentTime: "18:00", message: "Antes" }))).status).toBe(400);
    await DELETE(new Request("http://localhost/api/sandbox?" + new URLSearchParams(data)));
    expect(mock.reset).toHaveBeenCalledWith("tenant-1", phone);
  });
  it("recusa simulação com dia inexistente ou sem sessão isolada", async () => {
    for (const data of [{ simulationTime: "12:00", sessionId: crypto.randomUUID() }, { simulationTime: "24:01", simulationDate: "2027-01-02", sessionId: crypto.randomUUID() }, { simulationDate: "2027-02-29", sessionId: crypto.randomUUID() }, { simulationDate: "2027-01-02" }]) {
      expect((await POST(request({ ...data, message: "Oi", agentId: "agent-1" }))).status).toBe(400);
    }
    expect(mock.conversation).not.toHaveBeenCalled();
  });
  it("recusa agente de outra conta antes de criar conversa ou executar IA", async () => { mock.agent.mockResolvedValue(null); expect((await POST(request({ message: "Oi", agentId: "other" }))).status).toBe(404); expect(mock.agent).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: "tenant-1", archived: false }) })); expect(mock.conversation).not.toHaveBeenCalled(); });
  it("recusa documento alheio sem executar IA", async () => { mock.doc.mockResolvedValue(null); expect((await POST(request({ message: "Oi", agentId: "agent-1", draft }))).status).toBe(404); expect(mock.doc).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "doc-1", tenantId: "tenant-1", agentId: "agent-1" } })); expect(mock.turn).not.toHaveBeenCalled(); });
  it("compara com o histórico anterior em conversa isolada e mantém as travas de teste", async () => { const history = [{ role: "user", content: "Quero uma consulta" }, { role: "assistant", content: "Qual dia?" }]; const response = await POST(request({ message: "Sábado?", agentId: "agent-1", draft, compare: true, history })); expect(response.status).toBe(200); expect(mock.conversation).toHaveBeenCalledWith("tenant-1", expect.stringMatching(/^sandbox:agent-1:comparison:/), "Chat de teste", { isTest: true }); expect(mock.turn).toHaveBeenCalledWith(expect.objectContaining({ sandboxDraft: draft, historyOverride: history, inspect: true, skipEnabledCheck: true, skipUsageCheck: true, dryRunScheduling: true })); });
  it("o teste publicado não recebe rascunho nem override do cliente", async () => { await POST(request({ message: "Oi", agentId: "agent-1", systemPromptOverride: "Malicioso" })); const input = mock.turn.mock.calls[0][0]; expect(input.sandboxDraft).toBeUndefined(); expect(input.systemPromptOverride).toBeUndefined(); expect(input.historyOverride).toBeUndefined(); });
  it("limita texto, documentos e histórico antes de gastar IA", async () => { for (const data of [{ message: "x".repeat(4001) }, { message: "Oi", draft: { ...draft, content: "x".repeat(500001) } }, { message: "Oi", history: Array.from({ length: 11 }, () => ({ role: "user", content: "Oi" })) }]) expect((await POST(request(data))).status).toBe(400); expect(mock.turn).not.toHaveBeenCalled(); });
  it("mantém o conteúdo do atendimento fora da resposta e do log web quando a IA falha", async () => {
    const message = "Paciente Exemplo, +55 11 99999-0100, confirmar procedimento";
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      mock.turn.mockRejectedValue(new Error(message));
      const response = await POST(request({ message, agentId: "agent-1", draft }));
      expect(response.status).toBe(503);
      expect(JSON.stringify(await response.json())).not.toContain(message);
      expect(errors.mock.calls).toEqual([["[sandbox] test failed"]]);
    } finally {
      errors.mockRestore();
    }
  });
  it("reiniciar com agente inexistente não arquiva outro teste", async () => { mock.agent.mockResolvedValue(null); expect((await DELETE(new Request("http://localhost/api/sandbox?agentId=other"))).status).toBe(404); expect(mock.reset).not.toHaveBeenCalled(); });
});
