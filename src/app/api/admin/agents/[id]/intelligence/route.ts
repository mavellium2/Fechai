import { auth } from "@/auth";
import { recordAudit } from "@/modules/audit/log";
import { loadAgentIntelligenceGraph } from "@/modules/agent-intelligence/graph-loader";
import { loadCompanyLearningView } from "@/modules/agent-intelligence/company-learning";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "Entre na conta para continuar." }, { status: 401 });
  if (session.user.role !== "SUPERADMIN") return Response.json({ error: "Acesso restrito ao administrador." }, { status: 403 });

  const { id } = await params;
  const url = new URL(request.url);
  const includeLearning = url.searchParams.get("learning") === "1";

  const graph = await loadAgentIntelligenceGraph(id);
  if (!graph) return Response.json({ error: "Agente não encontrado." }, { status: 404 });

  const companyLearning = includeLearning ? await loadCompanyLearningView(id) : null;

  if (url.searchParams.get("audit") === "1") {
    await recordAudit({
      event: "admin.agent_intelligence_viewed",
      tenantId: graph.agent.tenantId,
      target: { type: "Agent", id: graph.agent.id, label: graph.agent.name },
    });
  }

  return Response.json(
    { graph, companyLearning },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
