import { auth } from "@/auth";
import { loadCompanyLearningPage, loadCompanyLearningView } from "@/modules/agent-intelligence/company-learning";
import { isLearningKind } from "@/modules/agent-intelligence/learning-feed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Sem `offset`: totais, padrões e começo da lista. Com `offset`: só a página pedida, de um tipo ou de todos. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "Entre na conta para continuar." }, { status: 401 });
  if (session.user.role !== "SUPERADMIN") return Response.json({ error: "Acesso restrito ao administrador." }, { status: 403 });

  const { id } = await params;
  const query = new URL(request.url).searchParams;
  const tenantId = query.get("tenantId")?.trim() || undefined;
  const kind = query.get("kind");
  const offset = query.get("offset");

  const learning = offset === null
    ? await loadCompanyLearningView(id, tenantId)
    : await loadCompanyLearningPage(id, { tenantId, kind: isLearningKind(kind) ? kind : null, offset: Number(offset) });
  if (!learning) return Response.json({ error: "Empresa ou agente não encontrado." }, { status: 404 });

  return Response.json(learning, { headers: { "Cache-Control": "private, no-store" } });
}
