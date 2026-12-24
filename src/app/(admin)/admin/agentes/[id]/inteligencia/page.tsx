import { notFound } from "next/navigation";
import { after } from "next/server";
import { requireSuperadmin } from "@/lib/session";
import { recordAudit } from "@/modules/audit/log";
import { loadAgentIntelligenceGraph } from "@/modules/agent-intelligence/graph-loader";
import { AgentIntelligenceWorkspace } from "../../_components/neural-map/AgentIntelligenceWorkspace";

export const metadata = { title: "Inteligência do agente" };

export default async function AdminAgentIntelligencePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ aba?: string | string[] }>;
}) {
  await requireSuperadmin();
  const [{ id }, { aba }] = await Promise.all([params, searchParams]);

  const graph = await loadAgentIntelligenceGraph(id);
  if (!graph) notFound();

  after(async () => {
    await recordAudit({
      event: "admin.agent_intelligence_viewed",
      tenantId: graph.agent.tenantId,
      target: { type: "Agent", id: graph.agent.id, label: graph.agent.name },
    }).catch(() => {});
  });

  return <AgentIntelligenceWorkspace initialGraph={graph} initialView={typeof aba === "string" ? aba : undefined} />;
}
