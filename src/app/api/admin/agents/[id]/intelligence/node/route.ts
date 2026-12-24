import { auth } from "@/auth";
import { loadNeuralNodeDetail } from "@/modules/agent-intelligence/node-detail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "Entre na conta para continuar." }, { status: 401 });
  if (session.user.role !== "SUPERADMIN") return Response.json({ error: "Acesso restrito ao administrador." }, { status: 403 });

  const { id } = await params;
  const nodeId = new URL(request.url).searchParams.get("nodeId")?.trim() ?? "";
  if (!nodeId || nodeId.length > 160) return Response.json({ error: "Nó inválido." }, { status: 400 });

  const detail = await loadNeuralNodeDetail(id, nodeId);
  if (!detail) return Response.json({ error: "Elemento não encontrado." }, { status: 404 });

  return Response.json(detail, { headers: { "Cache-Control": "private, no-store" } });
}
