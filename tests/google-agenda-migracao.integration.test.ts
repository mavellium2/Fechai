import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { decryptSecret, encryptSecret } from "@/lib/crypto";

const databaseUrl = process.env.CRM_TEST_DATABASE_URL?.trim();
const exec = promisify(execFile);
const key = randomBytes(32).toString("base64");

describe.skipIf(!databaseUrl)("migração de tokens Google Agenda no PostgreSQL", () => {
  let db: typeof import("@/lib/prisma").prisma;
  const ids: string[] = [];

  beforeAll(async () => {
    const target = new URL(databaseUrl!);
    const local = ["localhost", "127.0.0.1", "[::1]"];
    if (!local.includes(target.hostname) || !/(?:^|[_-])(test|teste|sandbox|lab)(?:$|[_-])/i.test(target.pathname.slice(1))) {
      throw new Error("Use um PostgreSQL descartável em loopback.");
    }
    const live = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null;
    if (live && local.includes(live.hostname) && (live.port || "5432") === (target.port || "5432") && live.pathname === target.pathname) {
      throw new Error("A base de teste precisa ser separada da aplicação.");
    }
    vi.stubEnv("DATABASE_URL", databaseUrl!);
    vi.stubEnv("TENANT_SCOPE_GUARD", "throw");
    vi.stubEnv("ENCRYPTION_KEY", key);
    vi.stubEnv("GOOGLE_CLIENT_ID", "cliente-sintetico");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "segredo-sintetico");
    db = (await import("@/lib/prisma")).prisma;
  }, 20_000);

  afterAll(async () => {
    try {
      if (ids.length) await db.tenant.deleteMany({ where: { id: { in: ids } } });
    } finally {
      await db?.$disconnect();
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
  });

  async function connection(accessToken: string, refreshToken: string | null, provider = "google") {
    const { id: tenantId } = await db.tenant.create({ data: { name: "Clínica sintética" } });
    ids.push(tenantId);
    await db.calendarFeatures.create({ data: { tenantId, googleEnabled: true } });
    return db.calendarIntegration.create({
      data: { tenantId, provider, accessToken, refreshToken, expiresAt: new Date(0) },
    });
  }

  async function run(flag?: string, encryptionKey = key) {
    const result = await exec(process.execPath, [
      path.resolve("node_modules/tsx/dist/cli.mjs"), "scripts/cifra-tokens-google-agenda.ts", ...(flag ? [flag] : []),
    ], { env: { ...process.env, ENCRYPTION_KEY: encryptionKey }, timeout: 15_000 })
      .then(({ stdout, stderr }) => ({ status: 0, summary: stdout + stderr }))
      .catch((error: unknown) => {
        if (!(error instanceof Error) || !("code" in error) || error.code !== 1
          || !("stdout" in error) || typeof error.stdout !== "string"
          || !("stderr" in error) || typeof error.stderr !== "string") throw error;
        return { status: 1, summary: error.stdout + error.stderr };
      });
    expect(result.summary).not.toMatch(/TOKEN-[A-Z-]+|v1:/);
    expect(result.summary).not.toContain(encryptionKey);
    return result;
  }

  it("recusa uma chave incompatível, migra a base e permite criar, renovar e remover no adaptador", async () => {
    const [legacy, encrypted, withoutRefresh, anotherProvider] = await Promise.all([
      connection("TOKEN-ACESSO-LEGADO", "TOKEN-RENOVACAO-LEGADO"),
      connection(encryptSecret("TOKEN-ACESSO-CIFRADO"), encryptSecret("TOKEN-RENOVACAO-CIFRADO")),
      connection("TOKEN-ACESSO-SEM-RENOVACAO", ""),
      connection("v1:ilegivel", null, "outro-calendario"),
    ]);
    const row = (tenantId: string) => db.calendarIntegration.findUniqueOrThrow({ where: { tenantId } });

    expect(await run()).toMatchObject({ status: 0, summary: expect.stringContaining("tokens legados: 2") });
    expect(await run("--verificar")).toMatchObject({ status: 1, summary: expect.stringContaining("Legadas: 2. Credenciais ilegíveis: 0.") });
    expect(await run("--aplicar", randomBytes(32).toString("base64"))).toMatchObject({
      status: 1, summary: expect.stringContaining("Migração interrompida"),
    });
    expect(await row(legacy.tenantId)).toMatchObject({ accessToken: legacy.accessToken, refreshToken: legacy.refreshToken });

    expect(await run("--aplicar")).toMatchObject({ status: 0, summary: expect.stringContaining("Conexões atualizadas: 2") });
    const migrated = await row(legacy.tenantId);
    expect(decryptSecret(migrated.accessToken)).toBe("TOKEN-ACESSO-LEGADO");
    expect(decryptSecret(migrated.refreshToken!)).toBe("TOKEN-RENOVACAO-LEGADO");
    expect(await row(withoutRefresh.tenantId)).toMatchObject({ refreshToken: null });
    expect(await row(encrypted.tenantId)).toEqual(encrypted);
    expect(await row(anotherProvider.tenantId)).toEqual(anotherProvider);
    expect(await run("--verificar")).toMatchObject({ status: 0, summary: expect.stringContaining("verificadas: 3") });
    expect(await run("--aplicar")).toMatchObject({ status: 0, summary: expect.stringContaining("atualizadas: 0") });
    expect(await row(legacy.tenantId)).toEqual(migrated);

    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ access_token: "TOKEN-RENOVADO", expires_in: 3600 }))
      .mockResolvedValueOnce(Response.json({ id: "evento-teste" }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    const calendar = await import("@/modules/scheduling/google");
    const entry = {
      title: "Consulta sintética", startsAt: new Date("2026-12-09T14:00:00Z"),
      endsAt: new Date("2026-12-09T15:00:00Z"), timeZone: "America/Sao_Paulo",
    };
    await expect(calendar.pushEventToGoogle(legacy.tenantId, entry)).resolves.toBe("evento-teste");
    await expect(calendar.deleteEventFromGoogle(legacy.tenantId, "evento-teste")).resolves.toBe(true);
    expect(fetchMock.mock.calls[0][1]?.body).toBeInstanceOf(URLSearchParams);
    expect((fetchMock.mock.calls[0][1]?.body as URLSearchParams).get("refresh_token")).toBe("TOKEN-RENOVACAO-LEGADO");
    expect(fetchMock.mock.calls[2][1]).toMatchObject({ method: "DELETE", headers: { Authorization: "Bearer TOKEN-RENOVADO" } });
    expect(decryptSecret((await row(legacy.tenantId)).accessToken)).toBe("TOKEN-RENOVADO");
  }, 45_000);
});
