import { Bot, KeyRound } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { requireSuperadmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { planOf } from "@/modules/billing/plans";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { AdminAgentReplicator } from "./AdminAgentReplicator";

export const metadata = { title: "Copiar agente" };

export default async function AdminAgentsPage() {
  await requireSuperadmin();
  const tenants = await prisma.tenant.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      planKey: true,
      status: true,
      agents: {
        where: { archived: false },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
        select: { id: true, name: true, enabled: true, isPrimary: true },
      },
    },
  });

  const sources = tenants.flatMap((tenant) =>
    tenant.agents.map((agent) => ({
      id: agent.id,
      tenantId: tenant.id,
      name: agent.name,
      tenantName: tenant.name,
      primary: agent.isPrimary,
      enabled: agent.enabled,
    })),
  );
  const destinations = tenants.map((tenant) => ({
    id: tenant.id,
    label: tenant.name,
    status: tenant.status,
    used: tenant.agents.length,
    limit: planOf(tenant.planKey).maxAgents,
  }));

  return (
    <div className="w-full space-y-6">
      <PageHeader
        eyebrow="agentes"
        title="Copiar agente entre empresas"
        description="Aproveite um agente pronto em outra conta, sem refazer a configuração."
        actions={
          <ButtonLink href="/admin/agentes/mcp" variant="outline" size="sm">
            <KeyRound size={14} aria-hidden />
            Acesso MCP
          </ButtonLink>
        }
      />

      {sources.length === 0 ? (
        <div className="rounded-surface border border-white/10 bg-white/5">
          <EmptyState
            icon={Bot}
            title="Nenhum agente disponível"
            description="Crie uma conta com agente para poder copiá-lo para outra empresa."
          />
        </div>
      ) : (
        <AdminAgentReplicator sources={sources} destinations={destinations} />
      )}
    </div>
  );
}
