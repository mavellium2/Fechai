import { createHmac, timingSafeEqual } from "node:crypto";
import { privateAudioHeaders } from "./http";

const LIFETIME = 5 * 60 * 1000;

/** O endereço assinado continua exigindo a sessão e a autorização da rota a cada leitura. */
export function authorizePlayback(request: Request, scope: { tenantId: string; userId: string; accessId?: string }) {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret || secret.length < 32) return new Response(null, { status: 503, headers: privateAudioHeaders });
  const { pathname, searchParams } = new URL(request.url);
  const now = Date.now();
  const sign = (expires: number) => createHmac("sha256", secret)
    .update(JSON.stringify(["voice-playback-v1", pathname, scope.tenantId, scope.userId, scope.accessId, expires]))
    .digest("hex");
  if (!searchParams.size) {
    const expires = now + LIFETIME;
    return new Response(null, {
      status: 307,
      headers: { ...privateAudioHeaders, Location: `?audio=${expires}.${sign(expires)}`, "Referrer-Policy": "no-referrer" },
    });
  }
  const token = searchParams.get("audio")?.match(/^(\d{13})\.([a-f0-9]{64})$/);
  const expires = Number(token?.[1]);
  if (!token || searchParams.size !== 1 || expires <= now || expires > now + LIFETIME
    || !timingSafeEqual(Buffer.from(token[2], "hex"), Buffer.from(sign(expires), "hex"))) {
    return new Response(null, { status: 404, headers: privateAudioHeaders });
  }
  return null;
}
