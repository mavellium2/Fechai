import { createHmac, timingSafeEqual } from "node:crypto";
import { isEncryptionConfigured } from "@/lib/crypto";

export type InstagramAppConfig = {
  appId: string;
  appSecret: string;
  verifyToken: string;
  /** Versão da Graph API (`vN.N`). */
  version: string;
  /** Origem https pública do Fechai (sem barra final). */
  origin: string;
  /** Endereço de retorno do OAuth; precisa estar cadastrado no app da Meta. */
  redirectUri: string;
};

/**
 * Configuração do app do Instagram. `null` quando algo falta: a integração
 * aparece como "Indisponível nesta instalação" e nenhuma rota opera.
 */
export function instagramAppConfig(): InstagramAppConfig | null {
  const appId = process.env.INSTAGRAM_APP_ID?.trim() ?? "";
  const appSecret = process.env.INSTAGRAM_APP_SECRET?.trim() ?? "";
  const verifyToken = process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN?.trim() ?? "";
  let origin = "";
  try {
    const url = new URL(process.env.NEXTAUTH_URL || process.env.NEXT_PUBLIC_SITE_URL || "");
    if (url.protocol === "https:") origin = url.origin;
  } catch {
    /* Sem origem https: integração indisponível. */
  }
  const configured = process.env.META_GRAPH_API_VERSION?.trim() ?? "v26.0";
  const version = /^v\d+\.\d+$/.test(configured) ? configured : "v26.0";
  if (
    !/^\d{5,30}$/.test(appId) ||
    appSecret.length < 16 ||
    verifyToken.length < 32 ||
    !origin ||
    !isEncryptionConfigured()
  )
    return null;
  return { appId, appSecret, verifyToken, version, origin, redirectUri: `${origin}/api/integrations/instagram/callback` };
}

/** Valida `X-Hub-Signature-256` (`sha256=<hex>`) sobre os bytes exatos do corpo. Nunca lança. */
export function verifyInstagramSignature(rawBody: string, header: string | null): boolean {
  try {
    const secret = process.env.INSTAGRAM_APP_SECRET?.trim();
    if (!secret || !header?.startsWith("sha256=")) return false;
    const hex = header.slice("sha256=".length);
    if (!/^[a-f\d]{64}$/i.test(hex)) return false;
    const expected = createHmac("sha256", secret).update(rawBody).digest();
    const received = Buffer.from(hex, "hex");
    return received.length === expected.length && timingSafeEqual(received, expected);
  } catch {
    return false;
  }
}

/** Compara o verify token do handshake em tempo constante. */
export function verifyInstagramHandshakeToken(received: string | null | undefined): boolean {
  const expected = process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN?.trim() ?? "";
  if (expected.length < 32 || !received) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
