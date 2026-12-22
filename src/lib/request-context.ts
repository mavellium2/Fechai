import { headers } from "next/headers";

export type RequestContext = { ip: string; userAgent: string | null };

/**
 * Atrás do proxy o IP real é o primeiro item de `x-forwarded-for` — o
 * `request.ip` seria o do proxy, igual para todo mundo, o que anularia
 * qualquer contagem por IP.
 */
export async function requestContext(): Promise<RequestContext> {
  const headersList = await headers();
  const forwarded = headersList.get("x-forwarded-for");
  const ip =
    forwarded?.split(",")[0]?.trim() || headersList.get("x-real-ip") || "desconhecido";
  return { ip, userAgent: headersList.get("user-agent") };
}
