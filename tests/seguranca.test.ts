import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Readable, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGzip, gunzipSync } from "node:zlib";
import { createHmac } from "node:crypto";
import { clearSupportAccess, getSupportAccess, setSupportAccess, SUPPORT_ACCESS_TTL_MS } from "@/lib/impersonation";

const cookies = vi.hoisted(() => ({ values: new Map<string, string>(), set: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => ({ value: cookies.values.get(name) }),
    set: cookies.set,
  }),
}));

/**
 * Testes das funções de segurança que são puras — criptografia e limites.
 *
 * `src/lib/crypto.ts` e o guard de tamanho não são importados diretamente
 * porque puxam a cadeia de módulos do app (Redis, Prisma) e travariam o
 * processo do teste. As de `scripts/` não têm essa dependência e entram de
 * verdade.
 */

describe("Criptografia dos backups (scripts/backup-crypto.ts)", () => {
  let mod: typeof import("../scripts/backup-crypto");

  beforeAll(async () => {
    process.env.BACKUP_ENCRYPTION_KEY = "k".repeat(40);
    mod = await import("../scripts/backup-crypto");
  });

  async function cifrar(conteudo: Buffer): Promise<Buffer> {
    const pedacos: Buffer[] = [];
    const destino = new Writable({
      write(c: Buffer, _e: unknown, cb: () => void) {
        pedacos.push(c);
        cb();
      },
    });
    await pipeline(Readable.from(conteudo), createGzip({ level: 1 }), mod.createEncryptStream(), destino);
    return Buffer.concat(pedacos);
  }

  it("cifra e decifra sem perder um byte", async () => {
    // Grande o suficiente para atravessar vários chunks do stream — um bug de
    // buffer só aparece com múltiplos chunks, não com um dump de brinquedo.
    const original = Buffer.from("LINHA DE DUMP SQL; ".repeat(100_000), "utf8");
    const cifrado = await cifrar(original);
    expect(gunzipSync(mod.decryptBackup(cifrado)).equals(original)).toBe(true);
  });

  it("o arquivo cifrado não contém o texto original", async () => {
    const original = Buffer.from("SENHA_SECRETA_DO_CLIENTE".repeat(1000), "utf8");
    const cifrado = await cifrar(original);
    expect(cifrado.toString("utf8")).not.toContain("SENHA_SECRETA");
  });

  it("recusa a chave errada", async () => {
    const cifrado = await cifrar(Buffer.from("dados"));
    process.env.BACKUP_ENCRYPTION_KEY = "outra".repeat(10);
    expect(() => mod.decryptBackup(cifrado)).toThrow(/decifrar/i);
    process.env.BACKUP_ENCRYPTION_KEY = "k".repeat(40);
  });

  it("detecta adulteração (é o ponto de usar GCM)", async () => {
    const cifrado = await cifrar(Buffer.from("dados importantes".repeat(100)));
    const adulterado = Buffer.from(cifrado);
    adulterado[Math.floor(adulterado.length / 2)] ^= 0xff;
    expect(() => mod.decryptBackup(adulterado)).toThrow();
  });

  it("recusa arquivo truncado", () => {
    expect(() => mod.decryptBackup(Buffer.alloc(8))).toThrow(/corrompido/i);
  });

  it("lida com dump vazio", async () => {
    const cifrado = await cifrar(Buffer.alloc(0));
    expect(gunzipSync(mod.decryptBackup(cifrado)).length).toBe(0);
  });

  it("exige chave de tamanho mínimo", async () => {
    process.env.BACKUP_ENCRYPTION_KEY = "curta";
    expect(() => mod.createEncryptStream()).toThrow(/curta/i);
    process.env.BACKUP_ENCRYPTION_KEY = "k".repeat(40);
  });

  it("identifica backup cifrado pelo sufixo", () => {
    // É como o restore decide o que fazer — backup antigo, sem cifra, precisa
    // continuar restaurando.
    expect(mod.isEncryptedBackup("fechai-daily-x.sql.gz.enc")).toBe(true);
    expect(mod.isEncryptedBackup("fechai-daily-x.sql.gz")).toBe(false);
  });
});

describe("Cookie de acesso de suporte (SEG-19)", () => {
  const secret = "s".repeat(40);
  const cookieName = "fechai_support_access";
  const access = { actorId: "admin-1", tenantId: "t-1", accessId: "access-1" };

  beforeEach(() => {
    cookies.values.clear();
    cookies.set.mockReset().mockImplementation((name: string, value: string) => cookies.values.set(name, value));
    vi.stubEnv("AUTH_SECRET", secret);
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T00:00:00Z"));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("vincula o acesso ao superadmin e grava o cookie para o painel da clínica e para a área administrativa", async () => {
    const data = { ...access, expiresAt: new Date(Date.now() + SUPPORT_ACCESS_TTL_MS) };
    await setSupportAccess(data);
    await expect(getSupportAccess(access.actorId)).resolves.toEqual(data);
    await expect(getSupportAccess("admin-2")).resolves.toBeNull();
    expect(cookies.set).toHaveBeenLastCalledWith(cookieName, expect.any(String), expect.objectContaining({
      path: "/", httpOnly: true, sameSite: "strict", expires: data.expiresAt, maxAge: 1800,
    }));

    await clearSupportAccess();
    expect(cookies.set).toHaveBeenLastCalledWith(cookieName, "", expect.objectContaining({ path: "/", maxAge: 0 }));
    await expect(getSupportAccess(access.actorId)).resolves.toBeNull();
  });

  it("limita o acesso a 30 minutos e aplica o vencimento assinado", async () => {
    const expiresAt = new Date(Date.now() + SUPPORT_ACCESS_TTL_MS);
    await expect(setSupportAccess({ ...access, expiresAt: new Date(expiresAt.getTime() + 1) })).rejects.toThrow();
    await setSupportAccess({ ...access, expiresAt });
    vi.setSystemTime(expiresAt);
    await expect(getSupportAccess(access.actorId)).resolves.toBeNull();
  });

  it("recusa cookies adulterados ou assinados com outro segredo", async () => {
    const exp = Date.now() + 60_000;
    await setSupportAccess({ ...access, expiresAt: new Date(exp) });
    const original = cookies.values.get(cookieName)!;
    const [, signature] = original.split(".");
    const changed = Buffer.from(JSON.stringify({ ...access, mode: "readonly", tenantId: "t-2", exp })).toString("base64url");
    for (const value of [`${changed}.${signature}`, `${original}.extra`, `${original}z`]) {
      cookies.values.set(cookieName, value);
      await expect(getSupportAccess(access.actorId)).resolves.toBeNull();
    }
    cookies.values.set(cookieName, original);
    vi.stubEnv("AUTH_SECRET", "a".repeat(40));
    await expect(getSupportAccess(access.actorId)).resolves.toBeNull();
    vi.stubEnv("AUTH_SECRET", "curto");
    await expect(getSupportAccess(access.actorId)).resolves.toBeNull();
  });

  it("recusa o cookie antigo e exige modo de leitura e prazo mesmo em payload assinado", async () => {
    const exp = Date.now() + 60_000;
    const legacy = Buffer.from(JSON.stringify({ userId: "u-1", role: "OWNER", tenantId: "t-1", exp })).toString("base64url");
    const signature = createHmac("sha256", secret).update(legacy).digest("hex");
    cookies.values.set("fechai_impersonation", `${legacy}.${signature}`);
    await expect(getSupportAccess(access.actorId)).resolves.toBeNull();

    for (const payload of [
      { ...access, exp },
      { ...access, mode: "write", exp },
      { ...access, mode: "readonly" },
      { ...access, mode: "readonly", exp: Date.now() + SUPPORT_ACCESS_TTL_MS + 1 },
      { ...access, mode: "readonly", exp, role: "OWNER" },
    ]) {
      const raw = Buffer.from(JSON.stringify(payload)).toString("base64url");
      const signature = createHmac("sha256", secret).update("fechai-support-access-v1:").update(raw).digest("hex");
      cookies.values.set(cookieName, `${raw}.${signature}`);
      await expect(getSupportAccess(access.actorId)).resolves.toBeNull();
    }
  });
});
