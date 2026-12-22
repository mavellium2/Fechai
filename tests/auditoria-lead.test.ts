import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ auditLog: { findMany: vi.fn(), findUnique: vi.fn() }, lead: { findMany: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { tenantScopeProblem } from "@/lib/tenant-scope";
import { getAuditLog, LEAD_NOT_FOUND, listAuditLogs } from "@/modules/admin/audit-query";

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

describe("logs — reversões", () => {
  const reversedAt = new Date("2026-12-07T14:25:00.000Z");
  const olderDate = new Date("2026-12-06T15:00:00.000Z");
  const modern = {
    id: "novo-original",
    event: "agent.updated",
    revertible: true,
    revertedAt: null,
    revertedByEmail: null,
    revertLogId: null,
    reversal: { id: "nova-reversao", createdAt: reversedAt, actorEmail: "admin@example.test" },
  };
  const legacy = {
    id: "antigo-original",
    event: "agent.updated",
    revertible: true,
    revertedAt: olderDate,
    revertedByEmail: "outro-admin@example.test",
    revertLogId: "antiga-reversao",
    reversal: null,
  };

  beforeEach(() => vi.resetAllMocks());

  it("deriva o estado pela nova entrada e preserva as marcas legadas na lista e no detalhe", async () => {
    db.auditLog.findMany.mockResolvedValue([modern, legacy]);
    db.auditLog.findUnique.mockResolvedValueOnce(modern).mockResolvedValueOnce(legacy);

    const { rows } = await listAuditLogs();
    const modernStatus = { revertedAt: reversedAt, revertedByEmail: "admin@example.test", revertLogId: "nova-reversao" };
    const legacyStatus = { revertedAt: olderDate, revertedByEmail: "outro-admin@example.test", revertLogId: "antiga-reversao" };
    expect(rows[0]).toMatchObject(modernStatus);
    expect(rows[1]).toMatchObject(legacyStatus);
    expect(rows[0]).not.toHaveProperty("reversal");
    expect(await getAuditLog(modern.id)).toMatchObject(modernStatus);
    expect(await getAuditLog(legacy.id)).toMatchObject(legacyStatus);
  });

  it("exclui as duas formas de reversão no filtro de eventos que ainda podem ser desfeitos", async () => {
    db.auditLog.findMany.mockResolvedValue([]);

    await listAuditLogs({ tenantId: "conta-a", onlyRevertible: true });

    expect(db.auditLog.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: "conta-a", revertible: true, revertedAt: null, reversal: { is: null } },
      select: expect.objectContaining({ reversal: { select: { id: true, createdAt: true, actorEmail: true } } }),
    }));
  });
});
