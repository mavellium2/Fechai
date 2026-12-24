import { auth } from "@/auth";
import { loadCategoryNodesPage } from "@/modules/agent-intelligence/category-pages";
import { NEURAL_CATEGORY_BY_ID, type NeuralCategoryId } from "@/modules/agent-intelligence/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "Entre na conta para continuar." }, { status: 401 });
  if (session.user.role !== "SUPERADMIN") return Response.json({ error: "Acesso restrito ao administrador." }, { status: 403 });

  const { id } = await params;
  const url = new URL(request.url);
  const rawCategory = url.searchParams.get("category") ?? "";
  if (!(rawCategory in NEURAL_CATEGORY_BY_ID)) {
    return Response.json({ error: "Categoria inválida." }, { status: 400 });
  }
  const count = (name: string) => Math.max(0, Number.parseInt(url.searchParams.get(name) ?? "0", 10) || 0);

  const page = await loadCategoryNodesPage(id, { categoryId: rawCategory as NeuralCategoryId, loaded: { first: count("first"), second: count("second") } });
  if (!page) return Response.json({ error: "Agente não encontrado." }, { status: 404 });

  return Response.json(page, { headers: { "Cache-Control": "private, no-store" } });
}
