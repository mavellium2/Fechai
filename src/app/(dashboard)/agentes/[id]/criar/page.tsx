import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requirePagePermission } from "@/lib/session";
import { getAgentOwned } from "@/modules/agents/manage";
import { agentBriefService } from "@/modules/agent-brief/service";
import { panelItems } from "@/modules/first-agent/brief-panel";
import { loadCreateContext } from "@/modules/first-agent/create-context";
import { listDrafts } from "@/modules/first-agent/drafts";
import { flowFor, parseEntry, pickEntry } from "@/modules/first-agent/entry";
import { CreateWorkspace } from "./CreateWorkspace";

export const metadata: Metadata = { title: "Criar agente" };

/** A origem da cópia só vale se for um agente da conta: o id vem da barra de endereço. */
async function copySource(tenantId: string, id: string | undefined) {
  return id ? (await getAgentOwned(tenantId, id)) ?? null : null;
}

/**
 * Criar agente (Fluxo B): o chat do assistente ao lado da ficha "Seu agente".
 * O agente já nasce desligado; ativar é decisão do dono, no painel de fechamento.
 */
export default async function CriarAgentePage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ entrada?: string; de?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const { tenantId } = await requirePagePermission("agentes:configurar");

  // 404 e não "acesso negado": para quem não é dono, o agente não existe.
  const agent = await getAgentOwned(tenantId, id);
  if (!agent || agent.archived) notFound();
  // Agente no ar se ajusta na tela dele; a criação é só até a primeira ativação.
  if (agent.enabled) redirect(`/agentes/${agent.id}`);

  const context = await loadCreateContext(tenantId, agent.id);
  if (!context || context.suspended) redirect("/agentes");

  const source = parseEntry(query.entrada) === "copia" ? await copySource(tenantId, query.de) : null;
  const requested = parseEntry(query.entrada);
  // Sem `?entrada=` (link de "Continuar"): decide pelo que a conta já tem, sem contar este agente.
  const entry = requested === "copia" ? (source ? "copia" : "novo") : requested ?? pickEntry({
    activated: context.otherAgents.filter((other) => other.enabled).length,
    drafts: (await listDrafts(tenantId)).filter((draft) => draft.id !== agent.id).length,
  });
  const flow = flowFor(entry, source?.id);

  const brief = await agentBriefService.getBrief(tenantId, agent.id);
  const [applicable, closing, blockers] = await Promise.all([
    agentBriefService.applicableQuestions(brief.role.value, context.niche),
    agentBriefService.closing(tenantId, agent.id),
    agentBriefService.activationBlockers(tenantId, agent.id),
  ]);

  return (
    <CreateWorkspace
      agent={{ id: agent.id, name: agent.name }}
      flow={flow}
      items={panelItems(brief, applicable)}
      closing={closing}
      blockers={blockers}
      numbers={context.numbers}
      hasActivated={context.hasActivated}
      otherAgents={context.otherAgents.map((other) => other.name)}
    />
  );
}
