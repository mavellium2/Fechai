import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), requirePermission: vi.fn(), requirePagePermission: vi.fn(), requireSuperadmin: vi.fn(),
  readChallenge: vi.fn(), findUser: vi.fn(), updateUsers: vi.fn(), audit: vi.fn(), forget: vi.fn(),
}));

vi.mock("@/auth", () => ({ auth: mocks.auth }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`REDIRECT ${path}`); } }));
vi.mock("@/lib/session", () => ({
  requirePermission: mocks.requirePermission,
  requirePagePermission: mocks.requirePagePermission,
  requireSuperadmin: mocks.requireSuperadmin,
}));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findFirst: mocks.findUser, updateMany: mocks.updateUsers } } }));
vi.mock("@/lib/login-throttle", () => ({
  clearLoginFailures: vi.fn(), formatRetryAfter: vi.fn(), peekLoginBlock: async () => ({ blocked: false }),
  registerLoginFailure: vi.fn(),
}));
vi.mock("@/modules/audit/log", () => ({ recordAudit: mocks.audit }));
vi.mock("@/modules/auth/attempts", () => ({ requestContext: async () => ({ ip: "192.0.2.1" }) }));
vi.mock("@/modules/auth/ip-block", () => ({ isIpBlocked: async () => false }));
vi.mock("@/modules/auth/session-state", () => ({ forgetSessionState: mocks.forget }));
vi.mock("@/modules/auth/totp-challenge", () => ({ readTotpChallenge: mocks.readChallenge }));
vi.mock("@/modules/auth/totp", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/modules/auth/totp")>(),
  matchTotpStep: (_secret: string, code: string) => code === "123456" ? 100 : null,
}));

import {
  activateTotp, beginTotpSetup, deactivateTotp, setOrganizationTotp,
} from "@/app/(security)/configuracoes/seguranca/actions";
import { decryptSecret } from "@/lib/crypto";
import { hashRecoveryCode } from "@/modules/auth/totp";

const challenge = { userId: "user", tenantId: "tenant", sessionVersion: 2 };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("ENCRYPTION_KEY", "chave-sintetica-do-teste-de-ativacao");
  mocks.auth.mockResolvedValue(null);
  mocks.readChallenge.mockResolvedValue(challenge);
  mocks.findUser.mockResolvedValue({
    id: "user", email: "teste@example.test", role: "SUPERADMIN", teamRole: "OWNER", extraPermissions: [],
    totpSecretCiphertext: null, totpLastStep: null, tenant: { requireTotp: false },
  });
  mocks.updateUsers.mockResolvedValue({ count: 1 });
});

afterEach(() => vi.unstubAllEnvs());

function form(ticket: string, code = "123456") {
  const request = new FormData();
  request.set("ticket", ticket);
  request.set("code", code);
  return request;
}

async function provisioning() {
  const result = await beginTotpSetup();
  if (!result.ok) throw new Error(result.error);
  return result;
}

describe("ativação do autenticador", () => {
  it("exige uma sessão autorizada ou o primeiro fator verificado antes de consultar a conta", async () => {
    mocks.readChallenge.mockResolvedValue(null);
    await expect(beginTotpSetup()).rejects.toThrow("REDIRECT /login");
    expect(mocks.findUser).not.toHaveBeenCalled();
    expect(mocks.updateUsers).not.toHaveBeenCalled();
  });

  it("explica a interrupção se a conta já não puder receber a ativação obrigatória", async () => {
    mocks.findUser.mockResolvedValue(null);
    await expect(beginTotpSetup()).rejects.toThrow("REDIRECT /login?error=totp_unavailable");
    expect(mocks.updateUsers).not.toHaveBeenCalled();
  });

  it("permite que o desafio do primeiro fator configure apenas a conta vinculada e ainda obrigada a ativar", async () => {
    const setup = await provisioning();
    expect(setup.qr).toMatch(/^data:image\/svg\+xml;base64,/);
    expect(mocks.findUser).toHaveBeenCalledWith(expect.objectContaining({ where: {
      id: "user", tenantId: "tenant", active: true, sessionVersion: 2, tenant: { status: "active" },
      totpSecretCiphertext: null, OR: [{ role: "SUPERADMIN" }, { tenant: { requireTotp: true } }],
    } }));

    mocks.readChallenge.mockResolvedValueOnce({ ...challenge, tenantId: "outro-tenant" });
    await expect(activateTotp(null, form(setup.ticket))).resolves.toMatchObject({ ok: false });
    expect(mocks.updateUsers).not.toHaveBeenCalled();

    mocks.readChallenge.mockResolvedValueOnce({ ...challenge, sessionVersion: 3 });
    await expect(activateTotp(null, form(setup.ticket))).resolves.toMatchObject({ ok: false });
    expect(mocks.updateUsers).not.toHaveBeenCalled();
    await expect(activateTotp(null, form(setup.secret))).resolves.toMatchObject({ ok: false });
    expect(mocks.updateUsers).not.toHaveBeenCalled();
  });

  it("só entrega códigos após gravar o segredo cifrado, o passo e hashes e revogar a versão anterior", async () => {
    const setup = await provisioning();
    expect(await activateTotp(null, form(setup.ticket, "000000"))).toMatchObject({ ok: false });
    expect(mocks.updateUsers).not.toHaveBeenCalled();

    const result = await activateTotp(null, form(setup.ticket));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.recoveryCodes).toHaveLength(10);
    const { where, data } = mocks.updateUsers.mock.calls[0][0];
    expect(where).toMatchObject({ id: "user", tenantId: "tenant", sessionVersion: 2, active: true, totpSecretCiphertext: null });
    expect(data).toMatchObject({
      totpLastStep: 100, sessionVersion: { increment: 1 }, totpRecoveryHashes: result.recoveryCodes.map(hashRecoveryCode),
    });
    expect(decryptSecret(data.totpSecretCiphertext)).toBe(setup.secret);
    expect(mocks.forget).toHaveBeenCalledOnce();
    expect(mocks.audit).toHaveBeenCalledExactlyOnceWith({
      event: "auth.totp_enabled", tenantId: "tenant",
      actor: { id: "user", email: "teste@example.test", role: "SUPERADMIN" },
      target: { type: "User", id: "user" },
    });
    expect(JSON.stringify(data)).not.toContain(setup.secret);
    for (const code of result.recoveryCodes) expect(JSON.stringify(data)).not.toContain(code);
  });

  it("não emite códigos ou auditoria quando outra alteração vence o CAS da ativação", async () => {
    const setup = await provisioning();
    mocks.updateUsers.mockResolvedValueOnce({ count: 0 });
    const result = await activateTotp(null, form(setup.ticket));
    expect(result).toMatchObject({ ok: false });
    expect(result).not.toHaveProperty("recoveryCodes");
    expect(mocks.audit).not.toHaveBeenCalled();
    expect(mocks.forget).not.toHaveBeenCalled();
  });

  it("confere permissões do painel para desativação e regra da equipe mesmo com desafio de ativação válido", async () => {
    mocks.requirePermission.mockRejectedValue(new Error("Sem sessão"));
    await expect(deactivateTotp(null, new FormData())).rejects.toThrow("Sem sessão");
    await expect(setOrganizationTotp(null, new FormData())).rejects.toThrow("Sem sessão");
    expect(mocks.requirePermission.mock.calls).toEqual([["seguranca:propria"], ["conta:gerenciar"]]);
    expect(mocks.findUser).not.toHaveBeenCalled();
  });
});
