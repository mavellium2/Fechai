import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Token do link de confirmação de e-mail. É assinado em vez de gravado: só
 * confirma que quem abriu recebe naquele endereço, e repetir não muda nada.
 */
export const VERIFICATION_TTL_DAYS = 7;

const secret = () => {
  const value = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!value) throw new Error("AUTH_SECRET ausente.");
  return value;
};

const sign = (payload: string) => createHmac("sha256", secret()).update(`confirmar-email:${payload}`).digest("base64url");

export function createVerificationToken(userId: string, email: string, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ u: userId, e: email, x: now + VERIFICATION_TTL_DAYS * 86_400_000 })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function readVerificationToken(token: string, now = Date.now()): { userId: string; email: string } | null {
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const data = JSON.parse(Buffer.from(payload, "base64url").toString()) as { u: string; e: string; x: number };
  return data.x > now ? { userId: data.u, email: data.e } : null;
}
