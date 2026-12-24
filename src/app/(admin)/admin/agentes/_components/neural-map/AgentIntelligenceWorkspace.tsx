"use client";

import dynamic from "next/dynamic";
import { useMemo, useState, useSyncExternalStore } from "react";
import { BrainCircuit, Copy, History, LayoutDashboard, Lightbulb } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { DetailHeader } from "@/components/ui/detail-header";
import { Skeleton } from "@/components/ui/skeleton";
import { ViewPanel, ViewTabs, type ViewTab } from "@/components/ui/view-tabs";
import type { AgentIntelligenceGraph } from "@/modules/agent-intelligence/types";
import { EMPTY_GRAPH_FILTERS } from "./graph-filter";
import { MapView } from "./MapView";
import { useAgentMap } from "./useAgentMap";

const TabLoading = () => <div role="status" aria-label="Carregando"><Skeleton className="h-96 w-full rounded-surface" /></div>;
// Só o mapa vem com a página. As outras abas chegam quando alguém abre.
const IntelligenceOverview = dynamic(() => import("./IntelligenceOverview").then((mod) => mod.IntelligenceOverview), { loading: TabLoading });
const CompanyLearningExplorer = dynamic(() => import("./CompanyLearningExplorer").then((mod) => mod.CompanyLearningExplorer), { loading: TabLoading });
const EvolutionView = dynamic(() => import("./EvolutionView").then((mod) => mod.EvolutionView), { loading: TabLoading });

type View = "mapa" | "resumo" | "aprendizado" | "evolucao";

const TABS: ViewTab<View>[] = [
  { id: "mapa", label: "Mapa", icon: BrainCircuit },
  { id: "resumo", label: "Visão geral", icon: LayoutDashboard },
  { id: "aprendizado", label: "O que aprendeu", icon: Lightbulb },
  { id: "evolucao", label: "Evolução", icon: History },
];

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(notify: () => void) {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
}

function Header({ agent }: { agent: AgentIntelligenceGraph["agent"] }) {
  return (
    <DetailHeader
      back={{ href: "/admin/agentes", label: "Agentes" }}
      title={agent.name}
      badges={<>{!agent.enabled && <Badge tone="neutral">Desligado</Badge>}{agent.isPrimary && <Badge tone="iris">Principal</Badge>}</>}
      description={<>{agent.tenantName}. {agent.objective || "Sem objetivo definido."}</>}
      descriptionTitle={agent.objective || undefined}
      actions={<ButtonLink href={`/admin/agentes?aba=copiar&clone=${encodeURIComponent(agent.id)}`} variant="action"><Copy size={16} aria-hidden />Copiar agente</ButtonLink>}
    />
  );
}

/** Tudo sobre um agente: mapa, resumo, aprendizado e evolução. A aba aberta fica na URL. */
export function AgentIntelligenceWorkspace({ initialGraph, initialView }: { initialGraph: AgentIntelligenceGraph; initialView: string | undefined }) {
  const map = useAgentMap(initialGraph);
  const { graph, select, setFilters } = map;
  const [view, setView] = useState<View>(() => TABS.find((tab) => tab.id === initialView)?.id ?? "mapa");
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, () => window.matchMedia(REDUCED_MOTION).matches, () => false);
  const nodeIds = useMemo(() => new Set(graph.nodes.map((node) => node.id)), [graph.nodes]);

  function open(next: View) {
    setView(next);
    window.history.replaceState(null, "", next === "mapa" ? window.location.pathname : `?aba=${next}`);
  }
  function openNode(nodeId: string) {
    // Filtro antigo poderia deixar o item escolhido apagado no mapa.
    setFilters(EMPTY_GRAPH_FILTERS);
    select(nodeId);
    open("mapa");
  }

  return (
    <div className="w-full space-y-4">
      <Header agent={graph.agent} />
      <ViewTabs tabs={TABS} active={view} onChange={open} label={`Informações de ${graph.agent.name}`} idBase="inteligencia" />
      <ViewPanel idBase="inteligencia" active={view}>
        {view === "mapa" && <MapView map={map} reducedMotion={reducedMotion} />}
        {view === "resumo" && <IntelligenceOverview metrics={graph.metrics} onOpenNode={openNode} />}
        {view === "aprendizado" && <CompanyLearningExplorer agentId={graph.agent.id} ownerTenantId={graph.agent.tenantId} companies={graph.linkedCompanies} nodeIds={nodeIds} onOpenNode={openNode} />}
        {view === "evolucao" && <EvolutionView series={graph.metrics.evolutionSeries} events={graph.timeline} generatedAt={graph.generatedAt} nodeIds={nodeIds} onOpenNode={openNode} />}
      </ViewPanel>
    </div>
  );
}
