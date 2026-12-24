"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Building2, ChevronRight, Copy, SearchX, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterPills } from "@/components/ui/filter-pills";
import { ListSection, listRow, listRowLink } from "@/components/ui/list-section";
import { SearchField } from "@/components/ui/search-field";
import { SelectMenu } from "@/components/ui/select-menu";
import { actionFocus, actionText } from "@/components/ui/action";
import { cn } from "@/lib/utils";
import type { AdminAgentFleetItem, AdminAgentHubData } from "@/modules/agent-intelligence/types";
import {
  ALL_SEGMENTS, EMPTY_AGENT_FILTERS, NO_SEGMENT, groupAgentsByClient, matchesStatus,
  type AgentListFilters, type AgentSort, type AgentStatusFilter, type ClientGroup,
} from "./agent-list";

const STATUS: { value: AgentStatusFilter; label: string }[] = [
  { value: "all", label: "Todos" },
  { value: "enabled", label: "Ligados" },
  { value: "disabled", label: "Desligados" },
  { value: "cloned", label: "Cópias" },
];

const SORT = [
  { value: "client_asc", label: "Empresa (A a Z)" },
  { value: "recent_desc", label: "Alterados recentemente" },
  { value: "questions_desc", label: "Mais dúvidas sem resposta" },
  { value: "knowledge_desc", label: "Mais documentos" },
];

const plural = (count: number, one: string, many: string) => `${count.toLocaleString("pt-BR")} ${count === 1 ? one : many}`;

/** O retrato em uma frase: a lista de agentes começa logo abaixo, também no celular. */
function Summary({ data }: { data: AdminAgentHubData }) {
  const openQuestions = data.agents.reduce((sum, agent) => sum + agent.counts.openGaps, 0);
  const { activeAgents, totalAgents, companiesWithAgents, reusableKnowledgeDocs, totalKnowledgeDocs } = data.kpis;
  const strong = "font-medium tabular-nums text-ink panel:text-white";
  return (
    <p className="max-w-prose text-base leading-relaxed text-neutral panel:text-white/70">
      <span className={strong}>{activeAgents === totalAgents ? plural(totalAgents, "agente ligado", "agentes ligados") : `${activeAgents} de ${plural(totalAgents, "agente ligado", "agentes ligados")}`}</span> em {plural(companiesWithAgents, "empresa", "empresas")}.{" "}
      {totalKnowledgeDocs > 0 && <><span className={strong}>{reusableKnowledgeDocs} de {plural(totalKnowledgeDocs, "documento", "documentos")}</span> {reusableKnowledgeDocs === 1 ? "pode" : "podem"} ir em cópias. </>}
      {openQuestions > 0
        ? <><span className={strong}>{plural(openQuestions, "dúvida", "dúvidas")} sem resposta.</span> <Link href="/admin/perguntas" className={cn("rounded-control font-medium underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2", actionText, actionFocus)}>Ver perguntas</Link></>
        : "Nenhuma dúvida sem resposta."}
    </p>
  );
}

function Filters({ data, filters, onChange }: { data: AdminAgentHubData; filters: AgentListFilters; onChange: (next: AgentListFilters) => void }) {
  const segments = useMemo(() => [
    { value: ALL_SEGMENTS, label: "Todo segmento" },
    ...data.segments.map((segment) => ({ value: segment, label: segment })),
    ...(data.agents.some((agent) => !agent.tenantSegment) ? [{ value: NO_SEGMENT, label: "Sem segmento" }] : []),
  ], [data]);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-3">
        <SearchField value={filters.search} onChange={(search) => onChange({ ...filters, search })} label="Buscar agentes" placeholder="Buscar por agente, empresa ou objetivo" className="flex-[1_1_18rem]" />
        <SelectMenu accent="signal" label="Segmento" value={filters.segment} options={segments} searchable={segments.length > 8} onChange={(segment) => onChange({ ...filters, segment })} className="min-w-0 flex-[1_1_9rem] sm:max-w-56" />
        <SelectMenu accent="signal" label="Ordenar" value={filters.sort} options={SORT} onChange={(sort) => onChange({ ...filters, sort: sort as AgentSort })} className="min-w-0 flex-[1_1_9rem] sm:max-w-56" />
      </div>
      <FilterPills label="Filtrar por situação" value={filters.status} onChange={(status) => onChange({ ...filters, status })} options={STATUS.map((option) => ({ ...option, count: data.agents.filter((agent) => matchesStatus(agent, option.value)).length }))} />
    </div>
  );
}

/** A linha inteira abre o agente; o botão de copiar fica por cima do link. */
function AgentRow({ agent, onClone }: { agent: AdminAgentFleetItem; onClone: (agentId: string) => void }) {
  const { documents, activeActions, openGaps } = agent.counts;
  return (
    <li className={listRow}>
      <div className="min-w-0 flex-[1_1_16rem]">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/admin/agentes/${agent.id}/inteligencia`} className={listRowLink}>{agent.name}</Link>
          {!agent.enabled && <Badge tone="neutral">Desligado</Badge>}
          {agent.primary && <Badge tone="iris">Principal</Badge>}
          {agent.clonedFromAgentId && <Badge tone="neutral">Cópia</Badge>}
        </div>
        <p className="mt-1 line-clamp-1 text-sm text-neutral panel:text-white/60">{agent.objective || "Sem objetivo definido"}</p>
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm tabular-nums text-neutral panel:text-white/65">
        <span>{plural(documents, "documento", "documentos")}</span>
        <span>{plural(activeActions, "habilidade", "habilidades")}</span>
        {openGaps > 0 && <span className="font-medium text-amber-800 panel:text-warn">{plural(openGaps, "dúvida sem resposta", "dúvidas sem resposta")}</span>}
      </p>
      <div className="flex items-center gap-2">
        <Button type="button" size="sm" variant="action" className="relative" aria-label={`Copiar ${agent.name}`} onClick={() => onClone(agent.id)}>
          <Copy size={14} aria-hidden />Copiar
        </Button>
        <ChevronRight size={16} aria-hidden className="text-neutral panel:text-white/50" />
      </div>
    </li>
  );
}

function ClientSection({ group, onClone }: { group: ClientGroup; onClone: (agentId: string) => void }) {
  return (
    <ListSection
      label={group.tenantName} icon={Building2} title={group.tenantName} subtitle={group.tenantSegment}
      aside={`${group.totalAgents} de ${plural(group.tenantAgentLimit, "vaga usada", "vagas usadas")}`}
    >
      {group.agents.map((agent) => <AgentRow key={agent.id} agent={agent} onClone={onClone} />)}
    </ListSection>
  );
}

/** Lista de agentes por empresa, com busca e filtros sempre à vista. */
export function AgentFleet({ data, onClone }: { data: AdminAgentHubData; onClone: (agentId: string) => void }) {
  const [filters, setFilters] = useState(EMPTY_AGENT_FILTERS);
  const groups = useMemo(() => groupAgentsByClient(data.agents, filters), [data.agents, filters]);
  const shown = groups.reduce((sum, group) => sum + group.agents.length, 0);
  return (
    <div className="space-y-6">
      <Summary data={data} />
      <Filters data={data} filters={filters} onChange={setFilters} />
      <p role="status" className="sr-only">{plural(shown, "agente encontrado", "agentes encontrados")}</p>
      {groups.length === 0 ? (
        <div className="rounded-surface border border-ink/10 bg-white panel:border-white/10 panel:bg-white/5">
          <EmptyState
            icon={SearchX} title="Nenhum agente com esses filtros" description="Tente outro termo ou volte a mostrar todos os agentes."
            action={<Button type="button" variant="action" onClick={() => setFilters(EMPTY_AGENT_FILTERS)}><X size={16} aria-hidden />Limpar filtros</Button>}
          />
        </div>
      ) : (
        <div className="space-y-4">{groups.map((group) => <ClientSection key={group.tenantId} group={group} onClone={onClone} />)}</div>
      )}
    </div>
  );
}
