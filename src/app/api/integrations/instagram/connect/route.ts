import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/session";
import { rateLimit } from "@/lib/rate-limit";
import { instagramAppConfig } from "@/modules/instagram/config";
import { buildInstagramAuthUrl } from "@/modules/instagram/connection";

export const runtime = "nodejs";

const back = (req: Request, query: string) => NextResponse.redirect(new URL(`/integracoes/instagram?${query}`, req.url), 303);

/** Inicia o OAuth do Instagram: exige sessão com permissão e redireciona para a autorização. */
export async function GET(req: Request) {
  if (!instagramAppConfig()) return back(req, "erro=indisponivel");
  let context;
  try {
    context = await requirePermission("integracoes:gerenciar");
  } catch (error) {
    const digest = (error as { digest?: unknown })?.digest;
    if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT")) throw error;
    return back(req, "erro=permissao");
  }
  const { session, tenantId } = context;
  const limited = await rateLimit("instagram-connect", `${tenantId}:${session.user.id}`, 20, 900);
  if (!limited.allowed) return back(req, "erro=limite");
  const unitParam = new URL(req.url).searchParams.get("unitId");
  const unitId = unitParam && /^[A-Za-z0-9_-]{1,64}$/.test(unitParam) ? unitParam : null;
  const url = buildInstagramAuthUrl({ tenantId, userId: session.user.id, unitId });
  return NextResponse.redirect(url, { status: 303, headers: { "Cache-Control": "no-store" } });
}
