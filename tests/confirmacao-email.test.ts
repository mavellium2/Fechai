import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { passesTurnstile } from "@/lib/turnstile";
import { createVerificationToken, readVerificationToken } from "@/modules/auth/verification-token";

beforeAll(() => vi.stubEnv("AUTH_SECRET", "segredo-de-teste"));

describe("link de confirmação de e-mail", () => {
  const link = () => createVerificationToken("u1", "ana@exemplo.test", 0);

  it("vale dentro do prazo", () => {
    const token = link();
    expect(readVerificationToken(token, 1000)).toEqual({ userId: "u1", email: "ana@exemplo.test" });
  });

  it("recusa vencido, adulterado e lixo", () => {
    const token = link();
    expect(readVerificationToken(token, 8 * 86_400_000)).toBeNull();
    expect(readVerificationToken(`${token}x`, 1000)).toBeNull();
    const forged = `${Buffer.from('{"u":"outro","e":"a@b.c","x":9e15}').toString("base64url")}.${token.split(".")[1]}`;
    expect(readVerificationToken(forged, 1000)).toBeNull();
    expect(readVerificationToken("qualquer", 1000)).toBeNull();
  });
});

describe("Turnstile", () => {
  afterEach(() => vi.unstubAllGlobals());
  const keys = () => { vi.stubEnv("TURNSTILE_SITE_KEY", "site"); vi.stubEnv("TURNSTILE_SECRET_KEY", "secret"); };

  it("sem chaves fica desligado", async () => {
    expect(await passesTurnstile(undefined, "1.1.1.1")).toBe(true);
  });

  it("com chaves, barra sem token e token recusado", async () => {
    keys();
    expect(await passesTurnstile(undefined, "1.1.1.1")).toBe(false);
    vi.stubGlobal("fetch", async () => Response.json({ success: false }));
    expect(await passesTurnstile("t", "1.1.1.1")).toBe(false);
  });

  it("Cloudflare fora do ar não fecha o cadastro", async () => {
    keys();
    vi.stubGlobal("fetch", async () => { throw new Error("rede"); });
    expect(await passesTurnstile("t", "1.1.1.1")).toBe(true);
  });
});
