import { describe, expect, it } from "vitest";
import { generateRecoveryCodes, generateTotpSecret, hashRecoveryCode, matchTotpStep, totpUri } from "../src/modules/auth/totp";

// Segredo sintético do apêndice B da RFC 6238, codificado em Base32.
const RFC_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

describe("códigos temporários e de recuperação", () => {
  it.each([
    [59, "287082", 1],
    [1_111_111_109, "081804", 37_037_036],
    [1_111_111_111, "050471", 37_037_037],
    [1_234_567_890, "005924", 41_152_263],
    [2_000_000_000, "279037", 66_666_666],
    [20_000_000_000, "353130", 666_666_666],
  ])("confere os seis últimos dígitos do vetor SHA-1 em %s", (unixSeconds, code, step) => {
    expect(matchTotpStep(RFC_SECRET, code, unixSeconds * 1000)).toBe(step);
  });

  it("aceita apenas o intervalo atual e os dois adjacentes", () => {
    expect(matchTotpStep(RFC_SECRET, "287082", 29_999)).toBe(1);
    expect(matchTotpStep(RFC_SECRET, "287082", 89_999)).toBe(1);
    expect(matchTotpStep(RFC_SECRET, "287082", 90_000)).toBeNull();
  });

  it("recusa formato inválido antes de comparar", () => {
    expect(matchTotpStep(RFC_SECRET, "287082\n", 59_000)).toBeNull();
    expect(matchTotpStep(RFC_SECRET, "２８７０８２", 59_000)).toBeNull();
    expect(matchTotpStep(RFC_SECRET, "287082", Number.NaN)).toBeNull();
    expect(matchTotpStep("--segredo-corrompido--", "287082", 59_000)).toBeNull();
  });

  it("monta uma URI de configuração compatível com aplicativos autenticadores", () => {
    const secret = generateTotpSecret();
    const email = "equipe+teste@example.test";
    const uri = new URL(totpUri(secret, email));

    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(uri.protocol).toBe("otpauth:");
    expect(uri.hostname).toBe("totp");
    expect(decodeURIComponent(uri.pathname)).toBe(`/Fechai:${email}`);
    expect(Object.fromEntries(uri.searchParams)).toEqual({
      secret, issuer: "Fechai", algorithm: "SHA1", digits: "6", period: "30",
    });
  });

  it("gera dez códigos distintos e permite digitar sem hífens ou com minúsculas", () => {
    const codes = generateRecoveryCodes();
    const hashes = codes.map(hashRecoveryCode);

    expect(new Set(codes).size).toBe(10);
    expect(new Set(hashes).size).toBe(10);
    for (const [index, code] of codes.entries()) {
      expect(code).toMatch(/^[A-Z2-7]{4}(?:-[A-Z2-7]{4}){5}$/);
      expect(hashes[index]).toMatch(/^[a-f0-9]{64}$/);
      expect(hashRecoveryCode(code.toLowerCase().replaceAll("-", " "))).toBe(hashes[index]);
    }
  });
});
