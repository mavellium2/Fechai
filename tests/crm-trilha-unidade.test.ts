import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  auditLog: { create: vi.fn() },
  lead: { findFirst: vi.fn() },
  tenant: { findUnique: vi.fn() },
  unit: { findFirst: vi.fn() },
}));

vi.mock("@/lib/prisma", () => ({ prisma: db }));

import { recordCrmTrail } from "@/modules/crm/trail";

const conversation = (tenantId: string, unitTenantId = tenantId) => ({
  tenantId, isTest: false, whatsappInstanceId: "canal-1",
  whatsappInstance: { tenantId, unitId: "filial-1", unit: { id: "filial-1", tenantId: unitTenantId } },
});

const trail = {
  tenantId: "conta-1", event: "handoff.assumed", actor: { kind: "system" }, leadId: "lead-1",
  meta: { via: "panel", conversationId: "conversa-1", unitId: "unidade-do-chamador" },
} as const;

beforeEach(() => {
  vi.resetAllMocks();
  db.tenant.findUnique.mockResolvedValue({ name: "Clínica" });
});

describe("unidade histórica da trilha CRM", () => {
  it("confere a conta, o lead e a conversa informada e carimba a unidade ligada ao canal", async () => {
    db.lead.findFirst.mockResolvedValue({ conversation: conversation("conta-1") });

    await recordCrmTrail(trail);

    expect(db.lead.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: {
      tenantId: "conta-1", id: "lead-1", isTest: false,
      conversation: { is: { id: "conversa-1", tenantId: "conta-1", isTest: false } },
    } }));
    expect(db.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      tenantId: "conta-1", event: "handoff.assumed",
      meta: { via: "panel", conversationId: "conversa-1", unitId: "filial-1" },
    }) });
    expect(db.unit.findFirst).not.toHaveBeenCalled();
  });

  it.each([
    ["conversa de outra conta", { conversation: conversation("conta-2") }],
    ["unidade de outra conta", { conversation: conversation("conta-1", "conta-2") }],
    ["lead e conversa incompatíveis", null],
  ])("mantém o evento sem unidade em caso de %s", async (_description, lead) => {
    db.lead.findFirst.mockResolvedValue(lead);

    await recordCrmTrail(trail);

    expect(db.unit.findFirst).not.toHaveBeenCalled();
    expect(db.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      meta: { via: "panel", conversationId: "conversa-1" },
    }) });
  });

  it("usa a unidade principal existente ao alterar um lead da conta que ainda não tem conversa", async () => {
    db.lead.findFirst.mockResolvedValue({ conversation: null });
    db.unit.findFirst.mockResolvedValue({ id: "principal-1" });

    await recordCrmTrail({ ...trail, event: "crm.opt_out_changed", meta: { optedOut: true } });

    expect(db.unit.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "conta-1", isPrimary: true } }));
    expect(db.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      event: "crm.opt_out_changed", meta: { optedOut: true, unitId: "principal-1" },
    }) });
  });

  it("mantém a trilha quando falha a consulta da unidade pelo lead", async () => {
    db.lead.findFirst.mockRejectedValue(new Error("consulta indisponível"));

    await recordCrmTrail(trail);

    expect(db.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      meta: { via: "panel", conversationId: "conversa-1" },
    }) });
  });
});
