import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  handoffSlaSettings: { findMany: vi.fn() },
  handoffNotice: { findMany: vi.fn(), findFirst: vi.fn() },
  conversation: { findFirst: vi.fn() }, message: { findFirst: vi.fn() },
  auditLog: { findFirst: vi.fn(), createMany: vi.fn() },
  tenant: { findUnique: vi.fn() }, lead: { findFirst: vi.fn() },
}));
const panel = vi.hoisted(() => ({
  reflectHandoffInGroup: vi.fn(), returnConversationToAi: vi.fn(), replyPendingAfterReturn: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/modules/crm/handoff-panel", () => panel);
vi.mock("@/modules/agent-engine/return-to-ai", () => panel);
vi.mock("@/modules/crm/handoff-sla", () => ({
  slaMinutes: (start: Date, now: Date) => (+now - +start) / 60000,
}));
import { scanAutoReturn } from "@/modules/agent-engine/handoff-auto-return";

const at = (minutes: number) => new Date(Date.UTC(2026, 11, 17, 10, minutes));
const notice = { id: "aviso", conversationId: "conversa", trigger: "unanswered", status: "waiting", createdAt: at(0) };
beforeEach(() => {
  vi.resetAllMocks();
  db.handoffSlaSettings.findMany.mockResolvedValue([{ tenantId: "conta", autoReturnHours: 4, autoReturnHumanStage: true }]);
  db.handoffNotice.findMany.mockResolvedValue([notice]);
  db.handoffNotice.findFirst.mockResolvedValue(notice);
  db.conversation.findFirst.mockResolvedValue({ leadId: "lead", lead: { stage: { kind: "waiting_human" } } });
  db.lead.findFirst.mockResolvedValue(null);
  db.auditLog.findFirst.mockResolvedValue(null);
  db.auditLog.createMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValue({ count: 0 });
  db.message.findFirst.mockResolvedValue(null);
  panel.returnConversationToAi.mockResolvedValue({ status: "returned", agentId: "agent" });
});

describe("prazo de uma dúvida que a IA não resolveu", () => {
  it.each(["waiting", "assumed"])("mantém a equipe e avisa uma vez no prazo (%s)", async status => {
    db.handoffNotice.findMany.mockResolvedValue([{ ...notice, status }]);
    db.handoffNotice.findFirst.mockResolvedValue({ ...notice, status });
    await scanAutoReturn(at(239));
    expect(panel.reflectHandoffInGroup).not.toHaveBeenCalled();
    expect(await scanAutoReturn(at(240))).toEqual({ returned: 0 });
    await scanAutoReturn(at(300));
    expect(db.auditLog.createMany).toHaveBeenCalledWith({
      skipDuplicates: true, data: [expect.objectContaining({
        tenantId: "conta", id: "unanswered-reminder:aviso", event: "handoff.sla_alerted", targetId: "lead",
      })],
    });
    expect(panel.reflectHandoffInGroup).toHaveBeenCalledOnce();
    expect(panel.reflectHandoffInGroup).toHaveBeenCalledWith("conta", "conversa", expect.stringContaining("4 h"), "aviso");
    expect(panel.returnConversationToAi).not.toHaveBeenCalled();
    expect(panel.replyPendingAfterReturn).not.toHaveBeenCalled();
  });
  it("não cobra novamente depois de uma resposta humana", async () => {
    db.message.findFirst.mockResolvedValue({ createdAt: at(60) });
    await scanAutoReturn(at(300));
    expect(panel.reflectHandoffInGroup).not.toHaveBeenCalled();
    expect(panel.returnConversationToAi).not.toHaveBeenCalled();
  });
  it("conserva o retorno automático para outros tipos de transferência", async () => {
    db.handoffNotice.findFirst.mockResolvedValue({ ...notice, trigger: "agent" });
    expect(await scanAutoReturn(at(240))).toEqual({ returned: 1 });
    expect(panel.replyPendingAfterReturn).toHaveBeenCalledWith("conta", "conversa", "agent");
    expect(db.auditLog.createMany).not.toHaveBeenCalled();
  });
});
