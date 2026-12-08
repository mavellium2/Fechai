import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const testUrl = process.env.CRM_TEST_DATABASE_URL?.trim();

describe.skipIf(!testUrl)("consumo dos códigos de recuperação TOTP no PostgreSQL", () => {
  let db: typeof import("@/lib/prisma").prisma;
  let verifyLoginTotp: typeof import("@/modules/auth/totp-login").verifyLoginTotp;
  let hashRecoveryCode: typeof import("@/modules/auth/totp").hashRecoveryCode;
  let tenantId: string | undefined;

  beforeAll(async () => {
    const test = new URL(testUrl!);
    const localHosts = ["localhost", "127.0.0.1", "[::1]"];
    if (!localHosts.includes(test.hostname) || !/(?:^|[_-])(test|teste|sandbox|lab)(?:$|[_-])/i.test(test.pathname.slice(1))) {
      throw new Error("CRM_TEST_DATABASE_URL deve apontar para um PostgreSQL local de teste.");
    }
    if (process.env.DATABASE_URL) {
      const app = new URL(process.env.DATABASE_URL);
      if (localHosts.includes(app.hostname) && (app.port || "5432") === (test.port || "5432") && app.pathname === test.pathname) {
        throw new Error("A base de teste precisa ser distinta de DATABASE_URL.");
      }
    }
    vi.stubEnv("DATABASE_URL", testUrl!);
    vi.stubEnv("TENANT_SCOPE_GUARD", "throw");
    db = (await import("@/lib/prisma")).prisma;
    ({ verifyLoginTotp } = await import("@/modules/auth/totp-login"));
    ({ hashRecoveryCode } = await import("@/modules/auth/totp"));
    ({ id: tenantId } = await db.tenant.create({ data: { name: "TOTP sintético", requireTotp: true } }));
  }, 30_000);

  afterAll(async () => {
    try {
      if (tenantId) await db.tenant.delete({ where: { id: tenantId } });
    } finally {
      await db?.$disconnect();
      vi.unstubAllEnvs();
    }
  });

  it("usa o mesmo código uma vez quando duas verificações chegam juntas", async () => {
    const code = "ABCD-EFGH-IJKL-MNOP-QRST-UVWX";
    const user = await db.user.create({
      data: {
        tenantId: tenantId!, email: randomUUID() + "@example.test", passwordHash: "fixture",
        totpSecretCiphertext: "fixture", totpRecoveryHashes: [hashRecoveryCode(code)], totpGoogleChallengeId: "desafio",
      },
      include: { tenant: { select: { requireTotp: true } } },
    });
    const results = await Promise.all([
      verifyLoginTotp(user, code, "desafio"),
      verifyLoginTotp(user, code, "desafio"),
    ]);
    expect(results.sort()).toEqual([false, true]);
    const state = await db.user.findFirst({
      where: { id: user.id, tenantId },
      select: { totpRecoveryHashes: true, totpGoogleChallengeId: true },
    });
    expect(state).toEqual({ totpRecoveryHashes: [], totpGoogleChallengeId: null });
    expect(await verifyLoginTotp(user, code, "desafio")).toBe(false);
  });
});
