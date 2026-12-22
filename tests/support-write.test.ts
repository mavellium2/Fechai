import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  current: vi.fn(), findGrant: vi.fn(), findClinic: vi.fn(), save: vi.fn(), audit: vi.fn(), transaction: vi.fn(),
}));
const tx = vi.hoisted(() => ({
  auditLog: { findFirst: mocks.findGrant }, tenant: { findFirst: mocks.findClinic, updateMany: mocks.save },
}));

vi.mock("@/lib/prisma", () => ({ prisma: { ...tx, $transaction: mocks.transaction } }));
vi.mock("@/modules/admin/support-access", () => ({ currentSupportAccess: mocks.current }));
vi.mock("@/modules/audit/log", () => ({ tryRecordAudit: mocks.audit }));
vi.mock("@/lib/protected-log", () => ({ logProtectedFailure: vi.fn() }));

import { enableSupportWrite, updateSupportClinicName } from "@/modules/admin/support-write";

const actor = { id: "admin-1", email: "suporte@example.test" };
const reason = "Corrigir o nome informado no cadastro";
const access = { actorId: actor.id, tenantId: "clinica-1", accessId: "acesso-1", ticket: "OP-19", reason: "Conferir os dados da clínica" };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.transaction.mockImplementation((operation) => operation(tx));
  mocks.current.mockResolvedValue({ ...access, expiresAt: new Date(Date.now() + 60_000) });
  mocks.findGrant.mockResolvedValue(null);
  mocks.findClinic.mockResolvedValue({ name: "Clínica anterior" });
  mocks.save.mockResolvedValue({ count: 1 });
  mocks.audit.mockResolvedValue(true);
});

describe("escrita justificada no suporte", () => {
  it("recusa a tentativa de escrita de uma sessão em modo de leitura", async () => {
    await expect(updateSupportClinicName(actor, "Clínica nova")).resolves.toMatchObject({ ok: false, error: expect.stringContaining("justificativa") });
    expect(mocks.current).toHaveBeenCalledWith(actor.id, tx);
    expect(mocks.findGrant).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        tenantId: access.tenantId, actorId: actor.id, targetType: "SupportAccess", targetId: access.accessId,
        event: "admin.support_write_enabled",
      },
    }));
    expect(mocks.findClinic).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("só libera a edição de uma sessão válida após persistir a segunda justificativa", async () => {
    await expect(enableSupportWrite(actor, "curto")).resolves.toMatchObject({ ok: false });
    expect(mocks.transaction).not.toHaveBeenCalled();
    await expect(enableSupportWrite(actor, reason)).resolves.toMatchObject({ ok: true });
    expect(mocks.audit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      event: "admin.support_write_enabled", tenantId: access.tenantId,
      target: { type: "SupportAccess", id: access.accessId },
      meta: { ticket: access.ticket, reason, expiresAt: expect.any(String) },
    }), tx);
    mocks.audit.mockResolvedValueOnce(false);
    await expect(enableSupportWrite(actor, reason)).resolves.toMatchObject({ ok: false });
  });

  it("grava e audita apenas o nome da clínica vinculada à sessão", async () => {
    mocks.findGrant.mockResolvedValue({ meta: { reason } });
    await expect(updateSupportClinicName(actor, " Clínica nova ")).resolves.toMatchObject({ ok: true });
    expect(mocks.save).toHaveBeenCalledExactlyOnceWith({
      where: { id: access.tenantId, name: "Clínica anterior", status: "active", users: { none: { role: "SUPERADMIN" } } },
      data: { name: "Clínica nova" },
    });
    expect(mocks.audit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      event: "admin.support_clinic_name_updated", tenantId: access.tenantId,
      before: { name: "Clínica anterior" }, after: { name: "Clínica nova" },
      meta: { reason, accessId: access.accessId, ticket: access.ticket },
    }), tx);
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
  });

  it("sessão encerrada e liberação expirada não salvam nenhuma alteração", async () => {
    mocks.current.mockResolvedValueOnce(null);
    await expect(updateSupportClinicName(actor, "Clínica nova")).resolves.toMatchObject({ ok: false });
    mocks.current.mockResolvedValueOnce({ ...access, expiresAt: new Date(Date.now() - 1) });
    mocks.findGrant.mockResolvedValue({ meta: { reason } });
    await expect(updateSupportClinicName(actor, "Clínica nova")).resolves.toMatchObject({ ok: false });
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });
});
