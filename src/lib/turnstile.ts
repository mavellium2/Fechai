import { logProtectedFailure } from "@/lib/protected-log";

/**
 * Cloudflare Turnstile: barra robôs no cadastro. Sem o par de chaves no
 * ambiente fica desligado, como o login com Google.
 */
const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export function turnstileSiteKey(): string | null {
  return process.env.TURNSTILE_SECRET_KEY && process.env.TURNSTILE_SITE_KEY ? process.env.TURNSTILE_SITE_KEY : null;
}

/**
 * Token ausente ou recusado barra. Cloudflare fora do ar deixa passar: o freio
 * por IP continua valendo, e uma queda deles não pode fechar o cadastro.
 */
export async function passesTurnstile(token: string | undefined, ip: string): Promise<boolean> {
  if (!turnstileSiteKey()) return true;
  if (!token) return false;
  try {
    const response = await fetch(VERIFY_URL, {
      method: "POST",
      body: new URLSearchParams({ secret: process.env.TURNSTILE_SECRET_KEY!, response: token, remoteip: ip }),
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return ((await response.json()) as { success?: boolean }).success === true;
  } catch {
    logProtectedFailure("[turnstile] verificação indisponível, seguindo sem ela");
    return true;
  }
}
