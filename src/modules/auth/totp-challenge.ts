import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { decode, encode } from "next-auth/jwt";

export const TOTP_SETTINGS_PATH = "/configuracoes/seguranca";
const MAX_AGE = 5 * 60;
const COOKIE_NAMES = { google: "fechai_2fa_google", enrollment: "fechai_2fa_enrollment" };

type ChallengeKind = keyof typeof COOKIE_NAMES;
type ChallengeIdentity = { userId: string; tenantId: string; sessionVersion: number };
type Challenge = ChallengeIdentity & { nonce: string };

function cookieOptions(kind: ChallengeKind) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: kind === "enrollment" ? TOTP_SETTINGS_PATH : "/",
  };
}

export async function writeTotpChallenge(kind: ChallengeKind, identity: ChallengeIdentity, nonce = randomUUID()) {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error("Chave do desafio de login indisponível.");
  const name = COOKIE_NAMES[kind];
  const token = await encode({
    secret, salt: name, maxAge: MAX_AGE,
    token: { kind, ...identity, nonce },
  });
  (await cookies()).set(name, token, { ...cookieOptions(kind), maxAge: MAX_AGE });
}

export async function readTotpChallenge(kind: ChallengeKind): Promise<Challenge | null> {
  const name = COOKIE_NAMES[kind];
  const token = (await cookies()).get(name)?.value;
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!token || !secret || token.length > 2048) return null;
  try {
    const claims = await decode({ token, secret, salt: name });
    if (!claims || claims.kind !== kind || typeof claims.exp !== "number" || claims.exp <= Date.now() / 1000) return null;
    const { userId, tenantId, sessionVersion, nonce } = claims;
    if (typeof userId !== "string" || !userId || typeof tenantId !== "string" || !tenantId
      || typeof sessionVersion !== "number" || !Number.isSafeInteger(sessionVersion) || sessionVersion < 0
      || typeof nonce !== "string" || !nonce) return null;
    return { userId, tenantId, sessionVersion, nonce };
  } catch {
    return null;
  }
}

export async function clearTotpChallenge(kind: ChallengeKind) {
  (await cookies()).set(COOKIE_NAMES[kind], "", { ...cookieOptions(kind), maxAge: 0 });
}
