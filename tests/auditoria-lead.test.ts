import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ auditLog: { findMany: vi.fn() }, lead: { findMany: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { tenantScopeProblem } from "@/lib/tenant-scope";
import { LEAD_NOT_FOUND, listAuditLogs } from "@/modules/audit/query";

function event(id: string, tenantId: string, targetId: string, extra: Record<string, unknown> = {}) {
  return { id, tenantId, event: "crm.stage_changed", targetType: "Lead", targetId, targetLabel: null, ...extra };
}

describe("logs — quem é o lead do evento", () => {
  beforeEach(() => vi.resetAllMocks());

  it("mostra o nome atual com o telefone mascarado, cada busca presa à conta do evento", async () => {
    db.auditLog.findMany.mockResolvedValue([
      event("1", "conta-a", "lead-a"),
      event("2", "conta-b", "lead-b"),
      event("3", "conta-a", "lead-excluido"),
      // Mesmo id numa conta que não é a dona: não pode herdar o nome.
      event("4", "conta-b", "lead-a"),
    ]);
    db.lead.findMany.mockResolvedValue([
      { id: "lead-a", tenantId: "conta-a", name: " Maria Teste ", phone: "5511900001234" },
      { id: "lead-b", tenantId: "conta-b", name: null, phone: "5511900005678" },
    ]);

    const { rows } = await listAuditLogs();

    expect(rows.map((row) => row.leadLabel)).toEqual([
      "Maria Teste · •••• 1234", "Contato sem nome · •••• 5678", LEAD_NOT_FOUND, LEAD_NOT_FOUND,
    ]);
    const query = db.lead.findMany.mock.calls[0][0];
    expect(query.where.OR).toEqual([
      { tenantId: "conta-a", id: { in: ["lead-a", "lead-excluido"] } },
      { tenantId: "conta-b", id: { in: ["lead-b", "lead-a"] } },
    ]);
    expect(tenantScopeProblem("Lead", "findMany", query)).toBeNull();
  });

  it("não consulta leads quando o evento já tem rótulo ou é sobre outra coisa", async () => {
    db.auditLog.findMany.mockResolvedValue([
      event("1", "conta-a", "lead-a", { event: "lead.created", targetLabel: "Maria Teste" }),
      event("2", "conta-a", "agente-a", { event: "agent.updated", targetType: "Agent" }),
    ]);

    const { rows } = await listAuditLogs();

    expect(rows.map((row) => row.leadLabel)).toEqual([null, null]);
    expect(db.lead.findMany).not.toHaveBeenCalled();
  });
});
