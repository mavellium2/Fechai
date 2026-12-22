import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUser: vi.fn(), findLogs: vi.fn(), getCookie: vi.fn(), setCookie: vi.fn(),
  clearCookie: vi.fn(), audit: vi.fn(), notify: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: { user: { findFirst: mocks.findUser }, auditLog: { findMany: mocks.findLogs } } }));
vi.mock("@/lib/impersonation", () => ({
  clearSupportAccess: mocks.clearCookie, getSupportAccess: mocks.getCookie, setSupportAccess: mocks.setCookie,
  SUPPORT_ACCESS_TTL_MS: 30 * 60_000,
}));
vi.mock("@/modules/audit/log", () => ({ tryRecordAudit: mocks.audit }));
vi.mock("@/modules/audit/support-notice", () => ({ notifySupportOwner: mocks.notify, PANEL_TICKET: "painel" }));

import { beginSupportAccess, currentSupportAccess, endSupportAccess } from "@/modules/admin/support-access";

const actor = { id: "suporte-admin", email: "suporte@example.test", tenantId: "mavellium" };
const input = "dono";
const detail = { reason: "Acesso aberto pelo painel administrativo.", ticket: "painel" };
const clinic = "clinica-teste";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getCookie.mockResolvedValue(null);
  mocks.findUser.mockResolvedValue({ tenantId: clinic });
  mocks.audit.mockResolvedValue(true);
  mocks.notify.mockResolvedValue(true);
});

describe("acesso técnico de suporte à clínica", () => {
  it.each([undefined, "", "dono\ninválido", { userId: "dono" }])("recusa alvo inválido antes de buscar a conta", async (badInput) => {
    expect(await beginSupportAccess(actor, badInput)).toMatchObject({ ok: false });
    expect(mocks.findUser).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
    expect(mocks.setCookie).not.toHaveBeenCalled();
  });

  it("restringe o alvo e registra o acesso antes de abrir a sessão e avisar o Dono", async () => {
    expect(await beginSupportAccess(actor, input)).toEqual({ ok: true });
    expect(mocks.findUser).toHaveBeenCalledWith(expect.objectContaining({ where: {
      id: "dono", tenantId: { not: actor.tenantId }, role: "OWNER", active: true,
      tenant: { status: "active", users: { none: { role: "SUPERADMIN" } } },
    } }));
    const [{ accessId, expiresAt }] = mocks.setCookie.mock.calls[0];
    expect(mocks.setCookie).toHaveBeenCalledExactlyOnceWith({ actorId: actor.id, tenantId: clinic, accessId, expiresAt });
    expect(mocks.audit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      event: "admin.support_access_started", tenantId: clinic, target: { type: "SupportAccess", id: accessId },
      meta: { accessId, ...detail, expiresAt: expiresAt.toISOString() },
    }));
    expect(mocks.audit.mock.invocationCallOrder[0]).toBeLessThan(mocks.setCookie.mock.invocationCallOrder[0]);
    expect(mocks.notify).toHaveBeenCalledWith({
      tenantId: clinic, ...detail, startedAt: expect.any(Date),
    });
  });

  it("bloqueia abertura sem trilha e registra quando o aviso por e-mail falha", async () => {
    mocks.audit.mockResolvedValueOnce(false);
    expect(await beginSupportAccess(actor, input)).toMatchObject({ ok: false });
    expect(mocks.setCookie).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
    mocks.notify.mockResolvedValueOnce(false);
    expect(await beginSupportAccess(actor, input)).toEqual({ ok: true });
    expect(mocks.audit).toHaveBeenLastCalledWith(expect.objectContaining({ event: "admin.support_notice_failed", tenantId: clinic }));
  });

  it("vincula a consulta ao autor e à conta e não reutiliza um acesso encerrado", async () => {
    const cookie = { actorId: actor.id, tenantId: clinic, accessId: "acesso", expiresAt: new Date("2026-12-07T14:30:00Z") };
    mocks.getCookie.mockResolvedValue(cookie);
    const opening = { event: "admin.support_access_started", meta: detail };
    mocks.findLogs.mockResolvedValueOnce([opening]);
    expect(await currentSupportAccess(actor.id)).toEqual({ ...cookie, ...detail });
    expect(mocks.findLogs).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
      tenantId: clinic, tenant: { status: "active", users: { none: { role: "SUPERADMIN" } } }, actorId: actor.id, targetId: "acesso",
    }) }));

    await endSupportAccess({ id: actor.id, email: actor.email });
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({
      event: "admin.support_access_ended", tenantId: clinic, target: { type: "SupportAccess", id: "acesso" },
    }));
    expect(mocks.clearCookie).toHaveBeenCalledOnce();
    mocks.findLogs.mockResolvedValueOnce([opening, { event: "admin.support_access_ended", meta: null }]);
    expect(await currentSupportAccess(actor.id)).toBeNull();
  });

  it("abrir outro painel registra a saída do anterior e para se não conseguir registrar", async () => {
    mocks.getCookie.mockResolvedValue({ actorId: actor.id, tenantId: "outra", accessId: "anterior" });
    expect(await beginSupportAccess(actor, input)).toEqual({ ok: true });
    expect(mocks.audit.mock.calls.map(([event]) => [event.event, event.tenantId])).toEqual([
      ["admin.support_access_ended", "outra"], ["admin.support_access_started", clinic],
    ]);
    mocks.setCookie.mockClear();
    mocks.audit.mockResolvedValueOnce(false);
    expect(await beginSupportAccess(actor, input)).toMatchObject({ ok: false });
    expect(mocks.setCookie).not.toHaveBeenCalled();
  });

  it("permite repetir o encerramento após falha de auditoria e limpa o cookie no logout", async () => {
    mocks.getCookie.mockResolvedValue({ actorId: actor.id, tenantId: clinic, accessId: "acesso" });
    mocks.audit.mockResolvedValue(false);
    expect(await endSupportAccess(actor)).toBe(false);
    expect(mocks.clearCookie).not.toHaveBeenCalled();
    expect(await endSupportAccess(actor, { signingOut: true })).toBe(false);
    expect(mocks.clearCookie).toHaveBeenCalledOnce();
  });
});
