import { Bot, KeyRound } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { requireSuperadmin } from "@/lib/session";
import { loadAdminAgentHubData } from "@/modules/agent-intelligence/fleet";
import { AdminAgentsHub, type HubTab } from "./_components/AdminAgentsHub";

export const metadata = { title: "Agentes" };

type SearchParams = Promise<{ aba?: string | string[]; clone?: string | string[] }>;

const tabOf = (value: unknown): HubTab => (value === "copiar" || value === "historico" ? value : "agentes");

export default async function AdminAgentsPage({ searchParams }: { searchParams: SearchParams }) {
  await requireSuperadmin();
  const [data, params] = await Promise.all([loadAdminAgentHubData(), searchParams]);

  return (
    <div className="w-full space-y-6">
      <PageHeader
        eyebrow="admin"
        title="Agentes"
        description="Veja o que cada agente sabe e copie um agente pronto para outra empresa."
        actions={<ButtonLink href="/admin/agentes/mcp" variant="action" size="sm"><KeyRound size={14} aria-hidden />Acesso MCP</ButtonLink>}
      />
      {data.agents.length === 0 ? (
        <div className="rounded-surface border border-ink/10 bg-white panel:border-white/10 panel:bg-white/5">
          <EmptyState icon={Bot} title="Nenhum agente ainda" description="Quando uma empresa criar o primeiro agente, ele aparece aqui." />
        </div>
      ) : (
        <AdminAgentsHub data={data} initialTab={tabOf(params.aba)} initialCloneAgentId={typeof params.clone === "string" ? params.clone : null} />
      )}
    </div>
  );
}
