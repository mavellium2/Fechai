import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const SECRET_BYTES = 20;
const PERIOD_SECONDS = 30;
const CODE_DIGITS = 6;
const ISSUER = "Fechai";

function encodeBase32(bytes: Buffer): string {
  let encoded = "";
  let value = 0;
  let bits = 0;

  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      encoded += BASE32[(value >>> bits) & 31];
    }
  }

  if (bits > 0) encoded += BASE32[(value << (5 - bits)) & 31];
  return encoded;
}

function decodeSecret(secret: string): Buffer | null {
  if (secret.length !== 32 || !/^[A-Z2-7]+$/.test(secret)) return null;

  const decoded = Buffer.alloc(SECRET_BYTES);
  let byte = 0;
  let value = 0;
  let bits = 0;

  for (const character of secret) {
    value = (value << 5) | BASE32.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      decoded[byte++] = (value >>> bits) & 255;
    }
  }

  return decoded;
}

export function generateTotpSecret(): string {
  return encodeBase32(randomBytes(SECRET_BYTES));
}

export function totpUri(secret: string, email: string): string {
  const query = new URLSearchParams({
    secret,
    issuer: ISSUER,
    algorithm: "SHA1",
    digits: String(CODE_DIGITS),
    period: String(PERIOD_SECONDS),
  });
  return `otpauth://totp/${ISSUER}:${encodeURIComponent(email)}?${query}`;
}

function codeForStep(secret: Buffer, step: number): Buffer {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", secret).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  const value = (digest.readUInt32BE(offset) & 0x7fffffff) % 10 ** CODE_DIGITS;
  return Buffer.from(String(value).padStart(CODE_DIGITS, "0"), "ascii");
}

/** Devolve o intervalo aceito. O serviço grava o valor para recusar reuso. */
export function matchTotpStep(secret: string, code: string, now = Date.now()): number | null {
  if (code.length !== CODE_DIGITS || !/^[0-9]+$/.test(code) || !Number.isSafeInteger(now) || now < 0) return null;

  const key = decodeSecret(secret);
  if (!key) return null;

  const currentStep = Math.floor(now / (PERIOD_SECONDS * 1000));
  const received = Buffer.from(code, "ascii");

  for (const step of [currentStep, currentStep - 1, currentStep + 1]) {
    if (step >= 0 && timingSafeEqual(received, codeForStep(key, step))) return step;
  }

  return null;
}

export function generateRecoveryCodes(): string[] {
  const codes = new Set<string>();
  while (codes.size < 10) {
    const characters = encodeBase32(randomBytes(15));
    codes.add(characters.replace(/(.{4})(?=.)/g, "$1-"));
  }
  return [...codes];
}

/** Cada código tem 120 bits aleatórios. O hash não depende da chave de cifra. */
export function hashRecoveryCode(code: string): string {
  const normalized = code.replace(/[\s-]+/g, "").toUpperCase();
  return createHash("sha256").update("fechai:totp:recovery:").update(normalized).digest("hex");
}
