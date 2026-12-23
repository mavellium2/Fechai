import { NextResponse } from "next/server";
import { PermissionDeniedError, requirePermission } from "@/lib/session";
import { FIRST_AGENT_PATH, FIRST_AGENT_SEEN_COOKIE } from "@/modules/first-agent/redirect";

/**
 * Marca que a pessoa já foi levada ao primeiro agente nesta sessão de
 * navegação e segue para a página. O redirecionamento do layout passa por
 * aqui, e é isto que impede o laço: o layout lê o cookie, nunca o grava.
 */
export async function GET(req: Request) {
  const to = new URL(FIRST_AGENT_PATH, req.url);
  try {
    await requirePermission("conta:gerenciar");
  } catch (error) {
    if (!(error instanceof PermissionDeniedError)) throw error;
    return NextResponse.redirect(new URL("/inicio", req.url));
  }
  const res = NextResponse.redirect(to);
  res.headers.set("Cache-Control", "no-store");
  // Sem `maxAge`: some quando o navegador fecha.
  res.cookies.set({
    name: FIRST_AGENT_SEEN_COOKIE,
    value: "1",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
  });
  return res;
}
