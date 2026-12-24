"use client";

import Link, { useLinkStatus } from "next/link";
import { useMemo, useState } from "react";
import { Building2, ChevronRight, SearchX, X } from "lucide-react";
import { actionFocus, actionText } from "@/components/ui/action";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterPills } from "@/components/ui/filter-pills";
import { ListSection, listRow, listRowLink } from "@/components/ui/list-section";
import { LoadingDots } from "@/components/ui/loading-dots";
import { SearchField } from "@/components/ui/search-field";
import { SelectMenu } from "@/components/ui/select-menu";
import { cn } from "@/lib/utils";
import type { GapResponders } from "@/modules/knowledge-gaps/settings";
import { EMPTY_ACCOUNT_FILTERS, accountTotals, matchesSituation, visibleAccounts, type AccountFilter, type AccountRow, type AccountSort, type QuestionRow } from "./account-list";

const SITUATIONS: { value: AccountFilter; label: string }[] = [
  { value: "all", label: "Todas" },
  { value: "open", label: "Com perguntas" },
  { value: "mavellium", label: "Mavellium responde" },
];
const SORT = [
  { value: "priority", label: "Esperam a Mavellium" },
  { value: "questions_desc", label: "Mais perguntas" },
  { value: "oldest", label: "Esperando há mais tempo" },
  { value: "name_asc", label: "Empresa (A a Z)" },
];
const WHO: Record<GapResponders, string> = { clinic: "A clínica responde", mavellium: "A Mavellium responde", both: "As duas respondem" };

const plural = (count: number, one: string, many: string) => `${count.toLocaleString("pt-BR")} ${count === 1 ? one : many}`;
const queueUrl = (accountId: string) => `/admin/perguntas?conta=${accountId}`;

/** O retrato em uma frase, como na tela de agentes. */
function Summary({ rows }: { rows: AccountRow[] }) {
  const { open, companies, mavellium } = accountTotals(rows);
  const strong = "font-medium tabular-nums text-ink panel:text-white";
  return (
    <p className="max-w-prose text-base leading-relaxed text-neutral panel:text-white/70">
      {open === 0 ? "Nenhuma pergunta esperando resposta." : (
        <>
          <span className={strong}>{plural(open, "pergunta esperando", "perguntas esperando")}</span> em {plural(companies, "empresa", "empresas")}.{" "}
          {mavellium === 0 ? "Nenhuma depende da Mavellium." : <><span className={strong}>{plural(mavellium, "depende", "dependem")}</span> da Mavellium.</>}
        </>
      )}
    </p>
  );
}

/** Mesmo espaço para a seta e para os pontos: a linha não pula enquanto a fila carrega. */
function LinkEnd() {
  const { pending } = useLinkStatus();
  return <span className="absolute right-4 top-1/2 grid w-5 -translate-y-1/2 place-items-center text-neutral sm:right-6 panel:text-white/50">{pending ? <LoadingDots size={3} /> : <ChevronRight size={16} aria-hidden />}</span>;
}

function Question({ accountId, question }: { accountId: string; question: QuestionRow }) {
  return (
    <li className={cn(listRow, "pr-12 sm:pr-14")}>
      <div className="min-w-0 flex-[1_1_16rem]">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`${queueUrl(accountId)}#pergunta-${question.id}`} prefetch={false} className={listRowLink}>{question.question}<LinkEnd /></Link>
          {question.hasDraft && <Badge tone="warn">Rascunho</Badge>}
        </div>
        <p className="mt-1 line-clamp-1 text-sm text-neutral panel:text-white/60">{question.agentName ? `Agente ${question.agentName}` : "Agente excluído"}</p>
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm tabular-nums text-neutral panel:text-white/65">
        <span>{plural(question.askedCount, "contato", "contatos")}</span>
        <span>{question.waiting}</span>
      </p>
    </li>
  );
}

function AccountSection({ row, searching }: { row: AccountRow; searching: boolean }) {
  const hidden = searching ? 0 : row.open - row.questions.length;
  return (
    <ListSection
      label={row.name} icon={Building2} subtitle={WHO[row.responders]}
      title={<Link href={queueUrl(row.id)} prefetch={false} className={cn("rounded-control hover:underline focus-visible:outline-none focus-visible:ring-2", actionFocus)}>{row.name}</Link>}
      aside={row.open > 0 ? <span className="font-medium text-amber-800 panel:text-warn">{plural(row.open, "pergunta na fila", "perguntas na fila")}</span> : "Nenhuma pergunta na fila"}
    >
      {row.questions.length > 0 && (
        <>
          {row.questions.map((question) => <Question key={question.id} accountId={row.id} question={question} />)}
          {hidden > 0 && (
            <li className="px-4 py-3 sm:px-6"><Link href={queueUrl(row.id)} prefetch={false} className={cn("rounded-control text-sm font-medium focus-visible:outline-none focus-visible:ring-2", actionText, actionFocus)}>Ver as {row.open.toLocaleString("pt-BR")} perguntas</Link></li>
          )}
        </>
      )}
    </ListSection>
  );
}

/** Perguntas por empresa, com a mesma montagem da lista de agentes. */
export function QuestionList({ rows }: { rows: AccountRow[] }) {
  const [filters, setFilters] = useState(() => ({ ...EMPTY_ACCOUNT_FILTERS, situation: (rows.some((row) => row.open > 0) ? "open" : "all") as AccountFilter }));
  const visible = useMemo(() => visibleAccounts(rows, filters), [rows, filters]);
  return (
    <div className="space-y-6">
      <Summary rows={rows} />
      <div className="space-y-3">
        <div className="flex flex-wrap gap-3">
          <SearchField value={filters.search} onChange={(search) => setFilters({ ...filters, search })} label="Buscar perguntas" placeholder="Buscar por pergunta, empresa ou agente" className="flex-[1_1_18rem]" />
          <SelectMenu accent="signal" label="Ordenar" value={filters.sort} options={SORT} onChange={(sort) => setFilters({ ...filters, sort: sort as AccountSort })} className="min-w-0 flex-[1_1_9rem] sm:max-w-56" />
        </div>
        <FilterPills
          label="Filtrar por situação" value={filters.situation} onChange={(situation) => setFilters({ ...filters, situation })}
          options={SITUATIONS.map((option) => ({ ...option, count: rows.filter((row) => matchesSituation(row, option.value)).length }))}
        />
      </div>
      <p role="status" className="sr-only">{plural(visible.length, "empresa encontrada", "empresas encontradas")}</p>
      {visible.length === 0 ? (
        <div className="rounded-surface border border-ink/10 bg-white panel:border-white/10 panel:bg-white/5">
          <EmptyState
            icon={SearchX} title="Nada com esses filtros" description="Tente outro termo ou volte a mostrar todas as empresas."
            action={<Button type="button" variant="action" onClick={() => setFilters(EMPTY_ACCOUNT_FILTERS)}><X size={16} aria-hidden />Limpar filtros</Button>}
          />
        </div>
      ) : (
        <div className="space-y-4">{visible.map((row) => <AccountSection key={row.id} row={row} searching={Boolean(filters.search.trim())} />)}</div>
      )}
    </div>
  );
}
