import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), requirePermission: vi.fn(), requireSuperadmin: vi.fn(), findUser: vi.fn(), updateUsers: vi.fn(),
  audit: vi.fn(), forget: vi.fn(), registerFailure: vi.fn(), peekBlock: vi.fn(),
}));

vi.mock("@/auth", () => ({ auth: mocks.auth }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`REDIRECT ${path}`); } }));
vi.mock("@/lib/session", () => ({
  requirePermission: mocks.requirePermission, requirePagePermission: vi.fn(), requireSuperadmin: mocks.requireSuperadmin,
}));
vi.mock("@/lib/prisma", () => ({ prisma: {
  user: { findFirst: mocks.findUser },
  $transaction: (run: (tx: unknown) => unknown) => Promise.resolve(run({ user: { updateMany: mocks.updateUsers } })),
} }));
vi.mock("@/lib/login-throttle", () => ({
  clearLoginFailures: vi.fn(), formatRetryAfter: () => "5 minutos", peekLoginBlock: mocks.peekBlock,
  registerLoginFailure: mocks.registerFailure,
}));
vi.mock("@/modules/audit/log", () => ({ recordAudit: mocks.audit }));
vi.mock("@/lib/request-context", () => ({ requestContext: async () => ({ ip: "192.0.2.1" }) }));
vi.mock("@/modules/auth/ip-block", () => ({ isIpBlocked: async () => false }));
vi.mock("@/modules/auth/session-state", () => ({ forgetSessionState: mocks.forget }));
vi.mock("@/modules/auth/totp-challenge", () => ({ readTotpChallenge: vi.fn() }));
vi.mock("@/modules/auth/totp", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/modules/auth/totp")>(),
  matchTotpStep: (_secret: string, code: string) => code === "123456" ? 100 : null,
}));

import { deactivateTotp } from "@/app/(security)/configuracoes/seguranca/actions";
import { encryptSecret } from "@/lib/crypto";
import { hashRecoveryCode } from "@/modules/auth/totp";

const recovery = "ABCD-EFGH-IJKL-MNOP-QRST-UVWX";
const profile = {
  id: "user", email: "teste@example.test", role: "OWNER", teamRole: "AGENT", extraPermissions: [],
  totpLastStep: 99, totpRecoveryHashes: [hashRecoveryCode(recovery)], tenant: { requireTotp: false },
};

function signIn(role: string) {
  const session = { user: { id: "user", tenantId: "tenant", role, sessionVersion: 2 } };
  mocks.auth.mockResolvedValue(session);
  mocks.requirePermission.mockResolvedValue({ session, tenantId: "tenant" });
  mocks.requireSuperadmin.mockResolvedValue(session);
}

function disable(code: string) {
  const form = new FormData();
  form.set("code", code);
  return deactivateTotp(null, form);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("ENCRYPTION_KEY", "chave-sintetica-do-teste-de-desativacao");
  signIn("OWNER");
  mocks.peekBlock.mockResolvedValue({ blocked: false });
  mocks.findUser.mockResolvedValue({ ...profile, totpSecretCiphertext: encryptSecret("segredo") });
  mocks.updateUsers.mockResolvedValue({ count: 1 });
});

afterEach(() => vi.unstubAllEnvs());

describe("desativação da verificação em duas etapas", () => {
  it.each(["OWNER", "SUPERADMIN"])("%s desativa com um código novo, encerra as sessões e deixa registro", async (role) => {
    signIn(role);
    expect(await disable("123456")).toEqual({ ok: true });
    const { where, data } = mocks.updateUsers.mock.calls[0][0];
    expect(where).toMatchObject({
      id: "user", tenantId: "tenant", sessionVersion: 2, active: true, tenant: { status: "active", requireTotp: false },
      OR: [{ totpLastStep: null }, { totpLastStep: { lt: 100 } }],
    });
    expect(data).toEqual({
      totpSecretCiphertext: null, totpLastStep: null, totpRecoveryHashes: [], totpGoogleChallengeId: null,
      sessionVersion: { increment: 1 },
    });
    expect(mocks.forget).toHaveBeenCalledWith("user");
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ event: "auth.totp_disabled", tenantId: "tenant" }));
  });

  it("aceita um código de recuperação de quem perdeu o celular", async () => {
    expect(await disable(recovery.toLowerCase())).toEqual({ ok: true });
    expect(mocks.updateUsers.mock.calls[0][0].where).toMatchObject({ totpRecoveryHashes: { equals: profile.totpRecoveryHashes } });
  });

  it.each(["", "000000", "AAAA-BBBB-CCCC-DDDD-EEEE-FFFF"])("recusa o código %j e conta a tentativa no freio", async (code) => {
    expect(await disable(code)).toMatchObject({ ok: false });
    expect(mocks.registerFailure).toHaveBeenCalledOnce();
    expect(mocks.updateUsers).not.toHaveBeenCalled();
  });

  it("recusa um código que já foi usado para entrar", async () => {
    mocks.findUser.mockResolvedValue({ ...profile, totpLastStep: 100, totpSecretCiphertext: encryptSecret("segredo") });
    expect(await disable("123456")).toMatchObject({ ok: false });
    expect(mocks.updateUsers).not.toHaveBeenCalled();
  });

  it("não confere códigos enquanto o freio de tentativas estiver ativo", async () => {
    mocks.peekBlock.mockResolvedValue({ blocked: true, retryAfterSeconds: 300 });
    expect(await disable("123456")).toEqual({ ok: false, error: "Tente de novo em 5 minutos." });
    expect(mocks.updateUsers).not.toHaveBeenCalled();
  });

  it("respeita a exigência do Dono", async () => {
    mocks.findUser.mockResolvedValue({ ...profile, totpSecretCiphertext: encryptSecret("segredo"), tenant: { requireTotp: true } });
    expect(await disable("123456")).toMatchObject({ ok: false });
    expect(mocks.updateUsers).not.toHaveBeenCalled();
  });

  it("não registra desativação quando outra alteração vence a gravação", async () => {
    mocks.updateUsers.mockResolvedValue({ count: 0 });
    expect(await disable("123456")).toMatchObject({ ok: false });
    expect(mocks.audit).not.toHaveBeenCalled();
    expect(mocks.forget).not.toHaveBeenCalled();
  });
});
