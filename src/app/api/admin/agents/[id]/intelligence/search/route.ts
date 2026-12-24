import { auth } from "@/auth";
import { searchAgentItems } from "@/modules/agent-intelligence/item-search";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "Entre na conta para continuar." }, { status: 401 });
  if (session.user.role !== "SUPERADMIN") return Response.json({ error: "Acesso restrito ao administrador." }, { status: 403 });

  const { id } = await params;
  const found = await searchAgentItems(id, new URL(request.url).searchParams.get("q") ?? "");
  if (!found) return Response.json({ error: "Agente não encontrado." }, { status: 404 });

  return Response.json(found, { headers: { "Cache-Control": "private, no-store" } });
}
