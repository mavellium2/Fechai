"use client";

import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { cn } from "@/lib/utils";
import type { AdminAgentFleetItem, AdminDestinationTenant } from "@/modules/agent-intelligence/types";
import type { CloneStudioState } from "./useCloneStudio";

const heading = "font-display text-base font-semibold text-ink panel:text-white";

function Vacancies({ destination }: { destination: AdminDestinationTenant }) {
  const free = Math.max(0, destination.limit - destination.used);
  return (
    <div className="mt-4 space-y-2">
      <p className="text-sm text-neutral panel:text-white/65">
        {free > 0 ? `${free === 1 ? "Resta 1 vaga" : `Restam ${free} vagas`} de agente no plano` : "Sem vaga de agente no plano"} ({destination.used} de {destination.limit} em uso). Até {destination.maxActiveActions} habilidades ligadas.
      </p>
      <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-ink/10 panel:bg-white/10">
        <div className={cn("h-full rounded-full", free > 0 ? "bg-success" : "bg-warn")} style={{ width: `${Math.min(100, Math.round((destination.used / Math.max(destination.limit, 1)) * 100))}%` }} />
      </div>
    </div>
  );
}

export function CloneRouteStep({
  studio, source, agents, destinations, onSelectSource,
}: {
  studio: CloneStudioState; source: AdminAgentFleetItem | undefined; agents: AdminAgentFleetItem[];
  destinations: AdminDestinationTenant[]; onSelectSource: (agentId: string) => void;
}) {
  const sources = agents.map((agent) => ({ value: agent.id, label: agent.name, hint: agent.tenantName }));
  const targets = destinations.map((item) => {
    const full = item.used >= item.limit;
    return { value: item.id, label: item.label, hint: full ? "Sem vaga" : `${item.used} de ${item.limit}`, disabled: full };
  }).sort((a, b) => Number(a.disabled) - Number(b.disabled));
  return (
    <div className="divide-y divide-ink/10 rounded-surface border border-ink/10 bg-white panel:divide-white/10 panel:border-white/10 panel:bg-white/5">
      <div className="grid divide-y divide-ink/10 lg:grid-cols-2 lg:divide-x lg:divide-y-0 panel:divide-white/10">
        <section className="min-w-0 p-4 sm:p-6">
          <h2 id="clone-source" className={heading}>Qual agente copiar?</h2>
          <SelectMenu
            accent="signal" className="mt-4" label="Agente de origem" labelledBy="clone-source" searchable={sources.length > 8}
            value={source?.id ?? ""} options={sources} placeholder="Escolha um agente" onChange={onSelectSource}
          />
          {source && <p className="mt-4 line-clamp-2 text-sm text-neutral panel:text-white/65">{source.tenantName}. {source.objective || "Sem objetivo definido."}</p>}
        </section>
        <section className="min-w-0 p-4 sm:p-6">
          <h2 id="clone-target" className={heading}>Para qual empresa?</h2>
          <SelectMenu
            accent="signal" className="mt-4" label="Empresa de destino" labelledBy="clone-target" searchable={targets.length > 8}
            value={studio.destinationId} options={targets} placeholder="Escolha uma empresa" onChange={studio.setDestinationId}
          />
          {studio.destination && <Vacancies destination={studio.destination} />}
        </section>
      </div>
      <section className="p-4 sm:p-6">
        <Field label="Nome da cópia" htmlFor="clone-name" optional hint="Se ficar em branco, a cópia usa o nome do agente de origem.">
          <Input {...fieldProps("clone-name", { hint: true })} className="max-w-md" value={studio.name} maxLength={60} placeholder={source?.name} onChange={(event) => studio.setName(event.target.value)} />
        </Field>
      </section>
    </div>
  );
}
