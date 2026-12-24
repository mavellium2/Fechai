"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { Bot, Copy, History } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { ViewPanel, ViewTabs, type ViewTab } from "@/components/ui/view-tabs";
import type { AdminAgentHubData } from "@/modules/agent-intelligence/types";
import { AgentFleet } from "./AgentFleet";
import { CloneHistory } from "./CloneHistory";

// A cópia é a parte mais pesada da tela e nem toda visita passa por ela.
const CloneStudio = dynamic(() => import("./CloneStudio").then((mod) => mod.CloneStudio), { loading: () => <div role="status" aria-label="Carregando"><Skeleton className="h-80 w-full rounded-surface" /></div> });

export type HubTab = "agentes" | "copiar" | "historico";

/** Central de agentes no admin. A aba e o agente ficam na URL, então recarregar não perde o lugar. */
export function AdminAgentsHub({ data, initialTab, initialCloneAgentId }: { data: AdminAgentHubData; initialTab: HubTab; initialCloneAgentId: string | null }) {
  const known = initialCloneAgentId && data.agents.some((agent) => agent.id === initialCloneAgentId) ? initialCloneAgentId : null;
  const [tab, setTab] = useState<HubTab>(known ? "copiar" : initialTab);
  const [sourceAgentId, setSourceAgentId] = useState<string | null>(known);

  function go(next: HubTab, agentId = sourceAgentId) {
    setTab(next);
    setSourceAgentId(agentId);
    const query = new URLSearchParams();
    if (next !== "agentes") query.set("aba", next);
    if (next === "copiar" && agentId) query.set("clone", agentId);
    window.history.replaceState(null, "", `/admin/agentes${query.size ? `?${query}` : ""}`);
  }

  const tabs: ViewTab<HubTab>[] = [
    { id: "agentes", label: "Agentes", icon: Bot, count: data.kpis.totalAgents },
    { id: "copiar", label: "Copiar agente", icon: Copy },
    { id: "historico", label: "Cópias feitas", icon: History, count: data.kpis.totalClonesRecorded },
  ];

  return (
    <div className="space-y-6">
      <ViewTabs tabs={tabs} active={tab} onChange={(next) => go(next)} label="Central de agentes" idBase="agentes" />
      <ViewPanel idBase="agentes" active={tab}>
        {tab === "agentes" && <AgentFleet data={data} onClone={(id) => go("copiar", id)} />}
        {tab === "copiar" && (
          <CloneStudio agents={data.agents} destinations={data.destinations} sourceAgentId={sourceAgentId} onSelectSource={(id) => go("copiar", id)} onDone={() => go("historico")} />
        )}
        {tab === "historico" && <CloneHistory items={data.recentClones} total={data.kpis.totalClonesRecorded} onStart={() => go("copiar")} />}
      </ViewPanel>
    </div>
  );
}
