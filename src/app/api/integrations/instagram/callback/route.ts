import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/session";
import { instagramAppConfig } from "@/modules/instagram/config";
import {
  completeInstagramConnection,
  InstagramConnectionError,
  readInstagramState,
} from "@/modules/instagram/connection";

export const runtime = "nodejs";

const back = (req: Request, query: string) =>
  NextResponse.redirect(new URL(`/integracoes/instagram?${query}`, req.url), {
    status: 303,
    headers: { "Cache-Control": "no-store" },
  });

/** Retorno do OAuth do Instagram. Nunca ecoa texto da Meta: só um código curto em `?erro=`. */
export async function GET(req: Request) {
  const config = instagramAppConfig();
  if (!config) return back(req, "erro=indisponivel");
  const q = new URL(req.url).searchParams;
  // Pessoa recusou ou a Meta devolveu erro: não repassa a descrição.
  if (q.get("error")) return back(req, "erro=negado");
  const code = q.get("code") ?? "";
  const state = q.get("state") ?? "";
  if (!code || !state || code.length > 2048 || state.length > 1024) return back(req, "erro=estado");

  let context;
  try {
    context = await requirePermission("integracoes:gerenciar");
  } catch (error) {
    const digest = (error as { digest?: unknown })?.digest;
    if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT")) throw error;
    return back(req, "erro=permissao");
  }
  // O estado só vale para quem o pediu, na mesma conta.
  const parsed = readInstagramState(config.appSecret, state);
  if (!parsed || parsed.tenantId !== context.tenantId || parsed.userId !== context.session.user.id)
    return back(req, "erro=estado");

  try {
    await completeInstagramConnection({ code, state });
  } catch (error) {
    if (error instanceof InstagramConnectionError) return back(req, `erro=${error.code}`);
    console.error("[instagram] falha ao concluir a conexão");
    return back(req, "erro=autorizacao");
  }
  revalidatePath("/integracoes");
  revalidatePath("/integracoes/instagram");
  return back(req, "conectado=1");
}
