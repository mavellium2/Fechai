import type { NextAuthConfig } from "next-auth";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn(),
  compare: vi.fn(), readChallenge: vi.fn(), writeChallenge: vi.fn(), clearChallenge: vi.fn(),
  peekBlock: vi.fn(), registerFailure: vi.fn(), clearFailures: vi.fn(), audit: vi.fn(),
  config: {} as NextAuthConfig,
}));

vi.mock("next-auth", () => ({
  default: (config: NextAuthConfig) => { mocks.config = config; return {}; },
  CredentialsSignin: class extends Error { code = ""; },
}));
vi.mock("next-auth/providers/credentials", () => ({
  default: (options: object) => ({ id: "credentials", ...options }),
}));
vi.mock("next-auth/providers/google", () => ({ default: () => ({ id: "google" }) }));
vi.mock("bcryptjs", () => ({ default: { compare: mocks.compare } }));
vi.mock("@/lib/prisma", () => ({
  prisma: { user: {
    findUnique: mocks.findUnique, findFirst: mocks.findFirst, update: mocks.update, updateMany: mocks.updateMany,
  } },
}));
vi.mock("@/lib/tenant-scope", () => ({ systemScope: (_name: string, run: () => unknown) => run() }));
vi.mock("@/lib/login-throttle", () => ({
  peekLoginBlock: mocks.peekBlock, registerLoginFailure: mocks.registerFailure, clearLoginFailures: mocks.clearFailures,
}));
vi.mock("@/lib/request-context", () => ({ requestContext: async () => ({ ip: "192.0.2.1", userAgent: null }) }));
vi.mock("@/modules/auth/attempts", () => ({ recordLoginAttempt: mocks.audit }));
vi.mock("@/modules/auth/ip-block", () => ({ isIpBlocked: async () => false }));
vi.mock("@/modules/auth/session-state", () => ({
  touchLastSeen: async () => {}, renewSessionToken: vi.fn(),
  SESSION_IDLE_SECONDS: 43_200, SESSION_UPDATE_SECONDS: 900,
}));
vi.mock("@/modules/auth/totp-challenge", () => ({
  readTotpChallenge: mocks.readChallenge, writeTotpChallenge: mocks.writeChallenge, clearTotpChallenge: mocks.clearChallenge,
  TOTP_SETTINGS_PATH: "/configuracoes/seguranca",
}));

import { hashRecoveryCode } from "@/modules/auth/totp";

type Provider = { id: string; authorize: (credentials: Record<string, string>) => Promise<unknown> };
const provider = (id: string) => (mocks.config.providers as unknown as Provider[]).find((item) => item.id === id)!;
const credentials = { email: "pessoa@example.test", password: "senha-sintética" };
const recovery = "ABCD-EFGH-IJKL-MNOP-QRST-UVWX";
const hash = hashRecoveryCode(recovery);
const user = {
  id: "u", tenantId: "t", sessionVersion: 4, active: true, role: "OWNER", teamRole: "VIEWER",
  email: credentials.email, name: null, passwordHash: "fixture", extraPermissions: [],
  totpSecretCiphertext: "fixture", totpRecoveryHashes: [hash], tenant: { requireTotp: false },
};

beforeAll(async () => {
  vi.stubEnv("AUTH_GOOGLE_ID", "fixture");
  vi.stubEnv("AUTH_GOOGLE_SECRET", "fixture");
  try {
    await import("@/auth");
  } finally {
    vi.unstubAllEnvs();
  }
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findUnique.mockResolvedValue(user);
  mocks.findFirst.mockResolvedValue(user);
  mocks.compare.mockResolvedValue(true);
  mocks.peekBlock.mockResolvedValue({ blocked: false });
  mocks.updateMany.mockResolvedValue({ count: 1 });
});

describe("segundo fator no login", () => {
  it("omite o erro do provedor e seus detalhes nos registros do Auth.js", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      mocks.config.logger!.error!(new Error("ana@example.test", { cause: { body: "5511000000000" } }));
      expect(log.mock.calls).toEqual([["[auth] falha na autenticação"]]);
    } finally {
      log.mockRestore();
    }
  });

  it("senha correta sem segundo fator não produz identidade nem limpa o freio", async () => {
    await expect(provider("credentials").authorize(credentials)).rejects.toMatchObject({ code: "totp_required" });
    expect(mocks.clearFailures).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalledWith(expect.objectContaining({ success: true }));

    await expect(provider("credentials").authorize({ ...credentials, code: "erro" })).rejects.toMatchObject({ code: "totp_invalid" });
    expect(mocks.registerFailure).toHaveBeenCalledOnce();
    expect(mocks.clearFailures).not.toHaveBeenCalled();
  });

  it("sem autenticador, a pessoa entra só com a senha, inclusive o superadmin", async () => {
    for (const role of ["OWNER", "SUPERADMIN"]) {
      mocks.findUnique.mockResolvedValueOnce({ ...user, role, totpSecretCiphertext: null });
      await expect(provider("credentials").authorize(credentials)).resolves.toMatchObject({ id: "u", role, totpVerified: false });
    }
    expect(mocks.writeChallenge).not.toHaveBeenCalled();
  });

  it("superadmin com autenticador ativo continua precisando do código", async () => {
    mocks.findUnique.mockResolvedValueOnce({ ...user, role: "SUPERADMIN" });
    await expect(provider("credentials").authorize(credentials)).rejects.toMatchObject({ code: "totp_required" });
  });

  it("quando o Dono exige da equipe, a primeira entrada só concede o desafio de ativação", async () => {
    mocks.findUnique.mockResolvedValueOnce({ ...user, totpSecretCiphertext: null, tenant: { requireTotp: true } });
    await expect(provider("credentials").authorize(credentials)).rejects.toMatchObject({ code: "totp_setup" });
    expect(mocks.writeChallenge).toHaveBeenCalledWith("enrollment", { userId: "u", tenantId: "t", sessionVersion: 4 });
    expect(mocks.audit).not.toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });

  it("só aceita a recuperação quando a atualização atômica consome o hash", async () => {
    await expect(provider("credentials").authorize({ ...credentials, code: recovery })).resolves.toMatchObject({ totpVerified: true });
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ tenantId: "t", sessionVersion: 4, totpRecoveryHashes: { equals: [hash] } }),
      data: { totpRecoveryHashes: [] },
    });
    mocks.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(provider("credentials").authorize({ ...credentials, code: recovery })).rejects.toMatchObject({ code: "totp_invalid" });
  });

  it("Google desvia para verificação e o JWT OAuth só aceita contas sem exigência de TOTP", async () => {
    const account = { provider: "google", type: "oauth" as const, providerAccountId: "sub-google" };
    const oauth = { account, user: { id: account.providerAccountId, email: credentials.email }, profile: { email_verified: true } };
    const callbacks = mocks.config.callbacks!;
    await expect(callbacks.signIn!(oauth)).resolves.toBe("/login/segundo-fator");
    expect(mocks.writeChallenge).toHaveBeenCalledWith("google", { userId: "u", tenantId: "t", sessionVersion: 4 }, expect.any(String));
    expect(mocks.audit).not.toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    await expect(callbacks.jwt!({ ...oauth, token: {} })).resolves.toBeNull();
  });

  it("Google exige desafio do navegador e consome o nonce junto ao código", async () => {
    await expect(provider("mfa-google").authorize({ code: recovery })).rejects.toMatchObject({ code: "totp_expired" });
    mocks.readChallenge.mockResolvedValue({ userId: "u", tenantId: "t", sessionVersion: 4, nonce: "desafio" });
    await expect(provider("mfa-google").authorize({ code: recovery })).resolves.toMatchObject({ totpVerified: true });
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ tenantId: "t", totpGoogleChallengeId: "desafio" }),
      data: { totpGoogleChallengeId: null, totpRecoveryHashes: [] },
    });
    expect(mocks.clearChallenge).toHaveBeenCalledWith("google");
  });
});
