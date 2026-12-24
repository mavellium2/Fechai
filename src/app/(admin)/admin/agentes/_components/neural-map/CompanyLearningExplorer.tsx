"use client";

import { useState } from "react";
import { Lightbulb, Lock, RotateCcw } from "lucide-react";
import { HorizontalBars } from "@/components/charts/HorizontalBars";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterPills } from "@/components/ui/filter-pills";
import { SelectMenu } from "@/components/ui/select-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { dateLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CompanyLearningSnapshot, LearningEntry, LearningKind, LinkedCompanySummary } from "@/modules/agent-intelligence/types";
import { useCompanyLearning, type CompanyLearningState } from "./useCompanyLearning";

const RELATION: Record<LinkedCompanySummary["relation"], string> = { owner: "Dona do agente", clone_source: "De onde foi copiado", clone_target: "Recebeu uma cópia" };
const KINDS: { value: LearningKind; label: string }[] = [
  { value: "open", label: "Sem resposta" },
  { value: "answered", label: "Dúvidas respondidas" },
  { value: "taught", label: "Ensinadas" },
  { value: "fixes", label: "Correções" },
  { value: "profile", label: "Ficha" },
];
const card = "rounded-surface border border-ink/10 bg-white panel:border-white/10 panel:bg-white/5";
const heading = "font-display text-base font-semibold text-ink panel:text-white";
const muted = "text-neutral panel:text-white/65";
const number = (value: number) => value.toLocaleString("pt-BR");

function LearningRow({ item, onOpen }: { item: LearningEntry; onOpen: (() => void) | null }) {
  return (
    <li className="space-y-2 px-4 py-4 sm:px-6">
      <h3 className="max-w-prose break-words text-sm font-medium text-ink panel:text-white">{item.title}</h3>
      <p className={cn("line-clamp-4 max-w-prose break-words text-sm leading-relaxed", item.kind === "open" ? "text-amber-800 panel:text-warn" : muted)}>{item.detail}</p>
      {item.examples.length > 0 && (
        <Disclosure variant="plain" label="Como os contatos perguntaram">
          <ul className={cn("mt-2 max-w-prose space-y-1 pl-4", muted)}>{item.examples.map((example, index) => <li key={index}>{example}</li>)}</ul>
        </Disclosure>
      )}
      <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 text-xs", muted)}>
        <span>{item.source}</span>
        {item.askedCount !== null && <span>{item.askedCount === 1 ? "Perguntada 1 vez" : `Perguntada ${number(item.askedCount)} vezes`}</span>}
        <time dateTime={item.at} className="tabular-nums">{dateLabel(new Date(item.at))}</time>
        {onOpen && <Button type="button" variant="ghost" size="sm" onClick={onOpen}>Ver no mapa</Button>}
      </div>
    </li>
  );
}

function KindFilter({ state, total, counts }: { state: CompanyLearningState; total: number; counts: CompanyLearningSnapshot["counts"] }) {
  const options = [{ value: null, label: "Tudo", count: total }, ...KINDS.map((option) => ({ ...option, count: counts[option.value] })).filter((option) => option.count > 0)];
  return (
    <FilterPills<LearningKind | null> label="Filtrar aprendizados" options={options} value={state.kind} onChange={state.chooseKind} />
  );
}

function LearningFeed({ state, learning, nodeIds, onOpenNode }: { state: CompanyLearningState; learning: CompanyLearningSnapshot; nodeIds: ReadonlySet<string>; onOpenNode: (id: string) => void }) {
  const { list, loadingMore, moreFailed } = state;
  const total = Object.values(learning.counts).reduce((sum, count) => sum + count, 0);
  if (total === 0) {
    return <div className={card}><EmptyState icon={Lightbulb} title="Nada aprendido ainda" description="Quando o agente não souber responder um contato, a pergunta aparece aqui com a resposta que a equipe der." /></div>;
  }
  const chosen = state.kind ? learning.counts[state.kind] : total;
  return (
    <section className={cn(card, "overflow-hidden")}>
      <header className="space-y-3 px-4 py-4 sm:px-6">
        <div>
          <h2 className={heading}>O que o agente aprendeu com {learning.tenant.name}</h2>
          {learning.conversationsAnalyzed > 0 && <p className={cn("mt-1 text-sm", muted)}>{learning.conversationsAnalyzed === 1 ? "1 conversa analisada" : `${number(learning.conversationsAnalyzed)} conversas analisadas`} desde o começo.</p>}
        </div>
        <KindFilter state={state} total={total} counts={learning.counts} />
      </header>
      {list ? (
        <ul className="divide-y divide-ink/10 border-t border-ink/10 panel:divide-white/10 panel:border-white/10">
          {list.learnings.map((item) => <LearningRow key={item.id} item={item} onOpen={learning.tenant.isOwnerTenant && nodeIds.has(item.nodeId) ? () => onOpenNode(item.nodeId) : null} />)}
        </ul>
      ) : loadingMore && <div role="status" aria-label="Carregando" className="space-y-3 border-t border-ink/10 p-4 sm:px-6 panel:border-white/10"><Skeleton className="h-16" /><Skeleton className="h-16" /><Skeleton className="h-16" /></div>}
      {(moreFailed || list?.nextOffset != null) && (
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-ink/10 px-4 py-3 sm:px-6 panel:border-white/10">
          <p role="status" className={cn("text-sm tabular-nums", muted)}>{moreFailed ? "Não carregou. Confira a conexão e tente de novo." : `Mostrando ${number(list?.learnings.length ?? 0)} de ${number(chosen)}`}</p>
          <Button type="button" variant="action" size="sm" loading={loadingMore} onClick={() => void state.loadMore()}>{moreFailed ? "Tentar de novo" : "Mostrar mais"}</Button>
        </footer>
      )}
    </section>
  );
}

/** Só entram as listas com dado: seis quadros vazios não informam nada. */
function Patterns({ patterns }: { patterns: CompanyLearningSnapshot["patterns"] }) {
  const lists = [
    { title: "O que mais procuram", items: patterns.topProcedures },
    { title: "Primeira dúvida dos contatos", items: patterns.topFirstQuestions },
    { title: "Por que não fecharam", items: patterns.topLossReasons },
    { title: "De onde são", items: patterns.topCities },
    { title: "O que elogiaram", items: patterns.praiseTopics },
    { title: "O que pediram para melhorar", items: patterns.improvementTopics },
  ].filter((list) => list.items.length > 0);
  if (lists.length === 0) return null;
  return (
    <aside aria-label="Padrões das conversas" className={cn(card, "divide-y divide-ink/10 panel:divide-white/10")}>
      {lists.map((list) => (
        <section key={list.title} className="p-4 sm:p-6">
          <h2 className={cn(heading, "mb-4")}>{list.title}</h2>
          <HorizontalBars empty="" points={list.items.map((item) => ({ key: item.label, label: item.label, value: item.count }))} />
        </section>
      ))}
    </aside>
  );
}

/** O que o agente aprendeu em cada empresa. Consulta só: nada daqui vai em cópias. */
export function CompanyLearningExplorer({ agentId, ownerTenantId, companies, nodeIds, onOpenNode }: {
  agentId: string; ownerTenantId: string; companies: LinkedCompanySummary[]; nodeIds: ReadonlySet<string>; onOpenNode: (nodeId: string) => void;
}) {
  const [tenantId, setTenantId] = useState(ownerTenantId);
  const state = useCompanyLearning(agentId, tenantId);
  const { learning, loading, failed, retry } = state;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className={cn("flex min-w-0 flex-[1_1_20rem] items-start gap-2 text-sm", muted)}>
          <Lock size={16} aria-hidden className="mt-0.5 shrink-0 text-amber-700 panel:text-warn" />
          O que está aqui fica nesta empresa e nunca vai em cópias. Nomes e telefones dos contatos ficam escondidos.
        </p>
        {companies.length > 1 && (
          <SelectMenu accent="signal" label="Empresa" value={tenantId} onChange={setTenantId} className="w-full sm:w-72" options={companies.map((company) => ({ value: company.tenantId, label: company.tenantName, hint: RELATION[company.relation] }))} />
        )}
      </div>
      {loading && (
        <div role="status" aria-label="Carregando o que o agente aprendeu" className="space-y-6">
          <Skeleton className="h-80 rounded-surface" />
        </div>
      )}
      {failed && (
        <Alert tone="danger">
          <p>Não foi possível carregar o que o agente aprendeu.</p>
          <Button type="button" variant="action" size="sm" className="mt-3" onClick={retry}><RotateCcw size={14} aria-hidden />Tentar de novo</Button>
        </Alert>
      )}
      {!loading && learning && (
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
          <LearningFeed state={state} learning={learning} nodeIds={nodeIds} onOpenNode={onOpenNode} />
          <Patterns patterns={learning.patterns} />
        </div>
      )}
    </div>
  );
}
