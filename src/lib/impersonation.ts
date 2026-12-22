import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

export const SUPPORT_ACCESS_TTL_MS = 30 * 60 * 1000;

const COOKIE_NAME = "fechai_support_access";
const COOKIE_PATH = "/";

type SupportAccess = {
  actorId: string;
  tenantId: string;
  accessId: string;
  expiresAt: Date;
};

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "strict" as const,
    secure: process.env.NODE_ENV === "production",
    path: COOKIE_PATH,
  };
}

function hmac(raw: string): Buffer {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET ausente ou curta demais para o acesso de suporte.");
  }
  return createHmac("sha256", secret).update("fechai-support-access-v1:").update(raw).digest();
}

function isValidId(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{1,150}$/.test(value);
}

function isValidExpiry(exp: unknown, now: number): exp is number {
  return typeof exp === "number" && Number.isInteger(exp) && exp > now && exp <= now + SUPPORT_ACCESS_TTL_MS;
}

/** Cookie exclusivo da área administrativa, vinculado ao ator e ao acesso auditado. */
export async function setSupportAccess(access: SupportAccess): Promise<void> {
  const { actorId, tenantId, accessId, expiresAt } = access;
  const exp = expiresAt.getTime();
  const now = Date.now();
  if (!isValidId(actorId) || !isValidId(tenantId) || !isValidId(accessId) || !isValidExpiry(exp, now)) {
    throw new Error("Acesso de suporte inválido.");
  }

  const raw = Buffer.from(JSON.stringify({ mode: "readonly", actorId, tenantId, accessId, exp })).toString("base64url");
  (await cookies()).set(COOKIE_NAME, `${raw}.${hmac(raw).toString("hex")}`, {
    ...cookieOptions(),
    expires: expiresAt,
    maxAge: Math.ceil((exp - now) / 1000),
  });
}

export async function getSupportAccess(actorId: string): Promise<SupportAccess | null> {
  if (!isValidId(actorId)) return null;
  const value = (await cookies()).get(COOKIE_NAME)?.value;
  if (!value || value.length > 1024) return null;

  const [raw, signature, ...extra] = value.split(".");
  if (!raw || !/^[a-zA-Z0-9_-]+$/.test(raw) || !signature || !/^[0-9a-f]{64}$/.test(signature) || extra.length) {
    return null;
  }

  try {
    if (!timingSafeEqual(hmac(raw), Buffer.from(signature, "hex"))) return null;
    const payload = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (
      payload?.mode !== "readonly" ||
      Object.keys(payload).length !== 5 ||
      payload.actorId !== actorId ||
      !isValidId(payload.tenantId) ||
      !isValidId(payload.accessId) ||
      !isValidExpiry(payload.exp, Date.now())
    ) {
      return null;
    }
    return { actorId, tenantId: payload.tenantId, accessId: payload.accessId, expiresAt: new Date(payload.exp) };
  } catch {
    return null;
  }
}

export async function clearSupportAccess(): Promise<void> {
  const jar = await cookies();
  // Cookie de antes de 22/12/2026, que só valia para /admin.
  jar.set(COOKIE_NAME, "", { ...cookieOptions(), path: "/admin", maxAge: 0 });
  jar.set(COOKIE_NAME, "", { ...cookieOptions(), maxAge: 0 });
}
