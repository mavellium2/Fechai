"use client";

import Link from "next/link";
import { useState } from "react";
import { Building2, ChevronRight, GitPullRequestArrow } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterPills } from "@/components/ui/filter-pills";
import { ListSection, listRow, listRowLink } from "@/components/ui/list-section";
import { cn } from "@/lib/utils";
import { groupByCompany, matchesProposal, type ProposalFilter, type ProposalRow } from "./mcp-list";

const FILTERS: { value: ProposalFilter; label: string }[] = [
  { value: "pending", label: "Esperando você" },
  { value: "closed", label: "Encerradas" },
  { value: "all", label: "Todas" },
];
const STATUS = {
  pending: { label: "Pendente", tone: "iris" }, applied: { label: "Aplicada", tone: "success" }, rejected: { label: "Recusada", tone: "neutral" },
  expired: { label: "Vencida", tone: "warn" }, stale: { label: "Desatualizada", tone: "warn" },
} as const;
const muted = "text-neutral panel:text-white/65";

/** Mudanças sugeridas por ferramentas de IA. A decisão acontece na página da proposta. */
export function ProposalList({ rows }: { rows: ProposalRow[] }) {
  const [filter, setFilter] = useState<ProposalFilter>("pending");
  const groups = groupByCompany(rows.filter((row) => matchesProposal(row, filter)));
  return (
    <div className="space-y-6">
      <FilterPills label="Filtrar propostas" value={filter} onChange={setFilter} options={FILTERS.map((option) => ({ ...option, count: rows.filter((row) => matchesProposal(row, option.value)).length }))} />
      {groups.length === 0 ? (
        <div className="rounded-surface border border-ink/10 bg-white panel:border-white/10 panel:bg-white/5">
          <EmptyState icon={GitPullRequestArrow} title={filter === "pending" ? "Nenhuma proposta esperando" : "Nenhuma proposta aqui"} description="Quando uma ferramenta com a permissão Propor mudanças sugerir algo, você aprova ou recusa por aqui." />
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map((group) => (
            <ListSection key={group.tenantId} label={group.tenantName} icon={Building2} title={group.tenantName}>
              {group.rows.map((row) => (
                <li key={row.id} className={listRow}>
                  <div className="min-w-0 flex-[1_1_16rem]">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/admin/agentes/propostas/${row.id}`} className={cn(listRowLink, "line-clamp-2 break-words")}>{row.reason || "Sem justificativa"}</Link>
                      <Badge tone={STATUS[row.status].tone}>{STATUS[row.status].label}</Badge>
                    </div>
                    <p className={cn("mt-1 text-sm", muted)}>Agente {row.agentName}</p>
                  </div>
                  <p className={cn("flex flex-wrap gap-x-4 gap-y-1 text-sm tabular-nums", muted)}><span>{row.when}</span>{row.deadline && <span>{row.deadline}</span>}</p>
                  <ChevronRight size={16} aria-hidden className="text-neutral panel:text-white/50" />
                </li>
              ))}
            </ListSection>
          ))}
        </div>
      )}
    </div>
  );
}
