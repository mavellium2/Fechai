import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * SEG-04: sessões revogáveis. A regra (`sessionProblem`) e a renovação do
 * token (`renewSessionToken`, que o callback `jwt` do Auth.js chama) com o
 * banco e o Redis simulados.
 */

const db = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), updateMany: vi.fn() },
}));
const cache = vi.hoisted(() => new Map<string, string>());
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/redis", () => ({
  redis: {
    get: vi.fn(async (key: string) => cache.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => { cache.set(key, value); return "OK"; }),
    del: vi.fn(async (key: string) => { cache.delete(key); return 1; }),
  },
}));

import {
  renewSessionToken,
  revokeSessions,
  SESSION_ABSOLUTE_MS,
  sessionProblem,
  type SessionState,
} from "@/modules/auth/session-state";

const ROOT = path.resolve(__dirname, "..");
const state = (over: Partial<SessionState> = {}): SessionState => ({
  active: true, sessionVersion: 3, teamRole: "OWNER", role: "OWNER", tenantId: "t-1",
  totpEnabled: false, requireTotp: false, ...over,
});

const dbState = (over: Partial<SessionState> = {}) => {
  const { totpEnabled, requireTotp, ...identity } = state(over);
  return { ...identity, totpSecretCiphertext: totpEnabled ? "segredo cifrado sintético" : null, tenant: { requireTotp } };
};

beforeEach(() => {
  cache.clear();
  db.user.findUnique.mockReset();
  db.user.updateMany.mockReset().mockResolvedValue({ count: 1 });
});

describe("regra da sessão (sessionProblem)", () => {
  const now = Date.UTC(2026, 10, 30, 12);

  it("vale com a mesma versão, a mesma conta e dentro de 7 dias", () => {
    expect(sessionProblem({ sessionVersion: 3, tenantId: "t-1", loginAt: now - 1000 }, state(), now)).toBeNull();
  });

  it("cai quando o usuário sumiu, foi desativado, a versão subiu ou mudou de conta", () => {
    expect(sessionProblem({ sessionVersion: 3 }, null, now)).toBe("missing");
    expect(sessionProblem({ sessionVersion: 3 }, state({ active: false }), now)).toBe("inactive");
    expect(sessionProblem({ sessionVersion: 2 }, state(), now)).toBe("version");
    expect(sessionProblem({ sessionVersion: 3, tenantId: "t-2" }, state(), now)).toBe("tenant");
  });

  it("cai depois de 7 dias mesmo em uso contínuo", () => {
    expect(sessionProblem({ sessionVersion: 3, loginAt: now - SESSION_ABSOLUTE_MS - 1 }, state(), now)).toBe("expired");
  });

  it("token de antes da regra (sem versão nem horário de login) vale como versão 0", () => {
    expect(sessionProblem({}, state({ sessionVersion: 0 }), now)).toBeNull();
    expect(sessionProblem({}, state({ sessionVersion: 1 }), now)).toBe("version");
  });

  it("só cobra o TOTP de quem ativou ou da equipe obrigada, inclusive para o superadmin", () => {
    const version = { sessionVersion: 3 };
    const verified = { ...version, totpVerified: true };
    expect(sessionProblem(version, state({ role: "SUPERADMIN" }), now)).toBeNull();
    expect(sessionProblem(version, state({ role: "SUPERADMIN", totpEnabled: true }), now)).toBe("totp");
    expect(sessionProblem(verified, state({ requireTotp: true }), now)).toBe("totp");
    expect(sessionProblem(version, state({ requireTotp: true }), now)).toBe("totp");
    expect(sessionProblem(version, state({ totpEnabled: true }), now)).toBe("totp");
    expect(sessionProblem(verified, state({ role: "SUPERADMIN", totpEnabled: true }), now)).toBeNull();
  });
});

describe("renovação do token (callback jwt)", () => {
  it("versão divergente apaga a sessão: trocou a senha no aparelho A, o B cai", async () => {
    db.user.findUnique.mockResolvedValue(dbState({ sessionVersion: 4 }));
    expect(await renewSessionToken({ sub: "u-1", sessionVersion: 3, tenantId: "t-1" })).toBeNull();
  });

  it("membro desativado perde o acesso na próxima requisição", async () => {
    db.user.findUnique.mockResolvedValue(dbState({ active: false }));
    expect(await renewSessionToken({ sub: "u-1", sessionVersion: 3, tenantId: "t-1" })).toBeNull();
  });

  it("papel novo vale sem sair e entrar de novo", async () => {
    db.user.findUnique.mockResolvedValue(dbState({ teamRole: "AGENT" }));
    const token = await renewSessionToken({ sub: "u-1", sessionVersion: 3, tenantId: "t-1", teamRole: "OWNER", seenAt: Date.now() });
    expect(token?.teamRole).toBe("AGENT");
  });

  it("usa o cache por até 60 s e relê o banco depois de revogar", async () => {
    db.user.findUnique.mockResolvedValue(dbState());
    const token = { sub: "u-1", sessionVersion: 3, tenantId: "t-1", seenAt: Date.now() };
    await renewSessionToken({ ...token });
    await renewSessionToken({ ...token });
    expect(db.user.findUnique).toHaveBeenCalledTimes(1);

    expect(await revokeSessions("t-1", "u-1")).toBe(true);
    expect(db.user.updateMany).toHaveBeenCalledWith({ where: { id: "u-1", tenantId: "t-1" }, data: { sessionVersion: { increment: 1 } } });
    db.user.findUnique.mockResolvedValue(dbState({ sessionVersion: 4 }));
    expect(await renewSessionToken({ ...token })).toBeNull();
    expect(db.user.findUnique).toHaveBeenCalledTimes(2);
  });

  it("relê o cache de antes do TOTP e jamais armazena o segredo", async () => {
    cache.set("session-state:u-1", JSON.stringify({ tenantId: "t-1", active: true, sessionVersion: 3 }));
    db.user.findUnique.mockResolvedValue(dbState({ role: "SUPERADMIN", totpEnabled: true }));
    expect(await renewSessionToken({ sub: "u-1", sessionVersion: 3, tenantId: "t-1" })).toBeNull();
    expect(db.user.findUnique).toHaveBeenCalledOnce();
    expect(cache.get("session-state:u-1")).not.toContain("segredo");
  });

  it("revogar só vale para usuário da conta informada", async () => {
    db.user.updateMany.mockResolvedValue({ count: 0 });
    expect(await revokeSessions("t-outra", "u-1")).toBe(false);
  });
});

describe("pontos que sobem a versão das sessões", () => {
  const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

  it("trocar a senha, sair de todos os dispositivos, redefinir pelo e-mail e a senha do admin", () => {
    expect(read("src/app/(dashboard)/configuracoes/actions.ts")).toMatch(/changePassword[\s\S]*revokeSessions\(/);
    expect(read("src/app/(dashboard)/configuracoes/actions.ts")).toMatch(/signOutEverywhere[\s\S]*revokeSessions\(/);
    expect(read("src/app/(auth)/redefinir-senha/actions.ts")).toContain("sessionVersion: { increment: 1 }");
    expect(read("src/modules/admin/service.ts")).toMatch(/adminSetUserPassword[\s\S]*sessionVersion: \{ increment: 1 \}/);
  });

  it("o Auth.js usa sessão curta e a renovação conferida", () => {
    const auth = read("src/auth.ts");
    expect(auth).toContain("maxAge: SESSION_IDLE_SECONDS");
    expect(auth).toContain("renewSessionToken(token, now)");
  });
});
