import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Member } from "@/lib/session";

const { audit, db, tx } = vi.hoisted(() => {
  const tx = {
    user: { findFirst: vi.fn() },
    lead: { findFirst: vi.fn() },
    contactErasureRequest: { createMany: vi.fn(), findFirst: vi.fn() },
  };
  return { tx, db: { ...tx, $transaction: vi.fn() }, audit: vi.fn() };
});
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/modules/audit/log", () => ({ tryRecordAudit: audit }));

import { loadContactErasureRequest, requestContactErasure } from "@/modules/contacts/privacy-erasure-request";

const owner: Member = { tenantId: "conta-a", userId: "dono", actorUserId: "dono", teamRole: "OWNER", impersonating: false };
const input = { reason: "TITULAR", confirmed: true };
const leadId = "contato-sintético";

beforeEach(() => {
  vi.resetAllMocks();
  tx.user.findFirst.mockResolvedValue({ teamRole: "OWNER", extraPermissions: [] });
  tx.lead.findFirst.mockResolvedValue({ id: leadId, erasureRequest: null });
  tx.contactErasureRequest.createMany.mockResolvedValue({ count: 1 });
  audit.mockResolvedValue(true);
  db.$transaction.mockImplementation((run) => run(tx));
});

describe("solicitação de eliminação do titular", () => {
  it("recusa sem confirmar, com motivo livre, em personificação ou em outra conta", async () => {
    for (const [tenantId, member, payload] of [
      [owner.tenantId, owner, { ...input, confirmed: "on" }],
      [owner.tenantId, owner, { ...input, reason: "Informação pessoal" }],
      [owner.tenantId, { ...owner, impersonating: true }, input],
      [owner.tenantId, { ...owner, actorUserId: "suporte" }, input],
      ["conta-b", owner, input],
    ] as const) {
      await expect(requestContactErasure(tenantId, member, leadId, payload)).resolves.toMatchObject({ ok: false });
    }
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("revalida o membro e grava a trilha só com protocolo e categoria na mesma transação", async () => {
    const result = await requestContactErasure(owner.tenantId, owner, leadId, input);
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) throw new Error("O protocolo de teste não foi registrado.");
    expect(tx.user.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: owner.userId, tenantId: owner.tenantId, role: "OWNER", active: true },
    }));
    expect(tx.lead.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: leadId, tenantId: owner.tenantId, isTest: false, tenant: { status: "active" } },
    }));
    expect(audit).toHaveBeenCalledWith({
      event: "privacy.contact_erasure_requested", tenantId: owner.tenantId,
      actor: { id: owner.userId, role: "OWNER" },
      target: { type: "ContactErasureRequest", id: result.protocol }, meta: { reason: "TITULAR" },
    }, tx);
  });

  it("cancela a transação se falhar a gravação do evento obrigatório", async () => {
    audit.mockResolvedValue(false);
    await expect(requestContactErasure(owner.tenantId, owner, leadId, input)).resolves.toMatchObject({ ok: false });
    await expect(db.$transaction.mock.results[0].value).rejects.toThrow("auditoria");
  });

  it("não divulga o protocolo se a conta ativa ou a permissão mudou", async () => {
    tx.user.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ teamRole: "VIEWER", extraPermissions: [] });
    await expect(requestContactErasure(owner.tenantId, owner, leadId, input)).resolves.toMatchObject({ ok: false });
    await expect(loadContactErasureRequest(owner.tenantId, owner, leadId)).resolves.toBeNull();
    expect(tx.lead.findFirst).not.toHaveBeenCalled();
  });
});
