"use client";

import { useEffect, useRef } from "react";
import { ChevronRight, SearchX, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FilterPills } from "@/components/ui/filter-pills";
import { SearchField } from "@/components/ui/search-field";
import { SelectMenu } from "@/components/ui/select-menu";
import { actionFocus, actionText } from "@/components/ui/action";
import { cn } from "@/lib/utils";
import type { PrivacyScope } from "@/modules/agent-intelligence/types";
import { EMPTY_GRAPH_FILTERS, entryCount, type CategoryEntry, type GraphFilters } from "./graph-filter";
import { GROUP_OF, MAP_GROUPS } from "./map-groups";
import type { AgentMapState } from "./useAgentMap";

const SCOPES: { value: PrivacyScope | "all"; label: string }[] = [
  { value: "all", label: "Tudo" },
  { value: "reusable", label: "Pode ir em cópias" },
  { value: "company_private", label: "Fica na empresa" },
];

const DAYS = [
  { value: "all", label: "Qualquer data" },
  { value: "7", label: "Últimos 7 dias" },
  { value: "30", label: "Últimos 30 dias" },
  { value: "90", label: "Últimos 90 dias" },
];

function ExplorerFilters({ map }: { map: AgentMapState }) {
  const { filters, setFilters, graph } = map;
  const set = (patch: Partial<GraphFilters>) => setFilters((prev) => ({ ...prev, ...patch }));
  const companies = [{ value: "all", label: "Toda empresa" }, ...graph.linkedCompanies.map((item) => ({ value: item.tenantId, label: item.tenantName }))];
  return (
    <div className="space-y-3 border-b border-ink/10 p-4 panel:border-white/10">
      <SearchField value={filters.search} onChange={(search) => set({ search })} label="Buscar no agente" placeholder="Buscar no agente" />
      <FilterPills size="sm" label="Filtrar por privacidade" options={SCOPES} value={filters.scope} onChange={(scope) => set({ scope })} />
      <div className="flex flex-wrap gap-2">
        <SelectMenu size="sm" accent="signal" label="Data de entrada" value={filters.days} options={DAYS} onChange={(days) => set({ days: days as GraphFilters["days"] })} className="min-w-0 flex-[1_1_8rem]" />
        {companies.length > 2 && <SelectMenu size="sm" accent="signal" label="Empresa" value={filters.company} options={companies} onChange={(company) => set({ company })} className="min-w-0 flex-[1_1_8rem]" />}
      </div>
    </div>
  );
}

function CategoryBranch({ entry, open, onOpen, map }: { entry: CategoryEntry; open: boolean; onOpen: () => void; map: AgentMapState }) {
  const { category, node, items } = entry;
  const row = useRef<HTMLLIElement>(null);
  const chosen = map.openCategory === category.id;
  const color = MAP_GROUPS[GROUP_OF[category.id]].css;
  const rest = Math.max(0, (node?.totalChildren ?? 0) - (node?.loadedChildren ?? 0));

  // Aberta pelo mapa, a parte pode estar fora da área visível da lista. Só ela rola, não a página.
  useEffect(() => {
    const list = row.current?.closest("[data-list]");
    if (chosen && row.current && list) list.scrollTop = row.current.offsetTop - 8;
  }, [chosen]);

  return (
    <li ref={row}>
      <button type="button" aria-expanded={open} onClick={onOpen} className={cn("flex w-full items-center gap-2 rounded-control px-2 py-2.5 text-left text-sm text-ink transition-colors hover:bg-ink/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset panel:text-white panel:hover:bg-white/5", actionFocus)}>
        <ChevronRight size={14} aria-hidden className={cn("shrink-0 text-neutral transition-transform motion-reduce:transition-none panel:text-white/50", open && "rotate-90")} />
        <span className={cn("min-w-0 flex-1 truncate", open && "font-medium")}>{category.shortLabel}</span>
        <span className="tabular-nums text-neutral panel:text-white/60">{entryCount(entry, map.narrowed).toLocaleString("pt-BR")}</span>
      </button>
      {open && (
        <ul className="mb-2 ml-4 border-l border-ink/10 pl-2 panel:border-white/10">
          {items.length === 0 && <li className="px-2 py-1.5 text-sm text-neutral panel:text-white/60">Nada aqui ainda.</li>}
          {items.map((item) => {
            const active = map.selected?.id === item.id;
            return (
              <li key={item.id}>
                <button type="button" aria-current={active || undefined} title={item.label} onClick={() => map.select(item.id)} className={cn(
                  "flex w-full items-center gap-2 rounded-control px-2 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset", actionFocus,
                  active ? "bg-ink/10 font-medium text-ink panel:bg-white/15 panel:text-white" : "text-neutral hover:bg-ink/5 hover:text-ink panel:text-white/65 panel:hover:bg-white/5 panel:hover:text-white",
                )}>
                  <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", !item.clonable && "border-[1.5px]")} style={item.clonable ? { backgroundColor: color } : { borderColor: color }} />
                  <span className="min-w-0 truncate">{item.label}</span>
                </button>
              </li>
            );
          })}
          {!map.narrowed && node?.hasMoreChildren && rest > 0 && (
            <li className="px-2 py-1">
              <Button type="button" size="sm" variant="ghost" loading={map.loadingCategory === category.id} disabled={map.loadingCategory !== null} onClick={() => void map.loadMore(category.id)}>Mostrar mais ({rest.toLocaleString("pt-BR")})</Button>
              {map.failedCategory === category.id && <p role="alert" className="mt-1 text-xs text-danger">Não carregou. Tente de novo.</p>}
            </li>
          )}
        </ul>
      )}
    </li>
  );
}

/** Tudo o que está no mapa em forma de lista: serve à busca, ao teclado e ao leitor de tela. */
export function MapExplorer({ map }: { map: AgentMapState }) {
  const { view, filters, openCategory, setOpenCategory } = map;
  const searching = filters.search.trim().length > 0;

  return (
    <section aria-label="Itens do agente" className="flex h-full min-h-0 flex-col overflow-hidden rounded-surface border border-ink/10 bg-white panel:border-white/10 panel:bg-white/5">
      <ExplorerFilters map={map} />
      <div data-list className="relative min-h-0 flex-1 overflow-y-auto p-2">
        {view.entries.length > 0 ? (
          <ul>
            {view.entries.map((entry) => (
              <CategoryBranch key={entry.category.id} entry={entry} map={map} open={searching || openCategory === entry.category.id} onOpen={() => setOpenCategory(openCategory === entry.category.id ? null : entry.category.id)} />
            ))}
          </ul>
        ) : (
          <div className="flex flex-col items-center gap-2 px-4 py-8 text-center text-sm text-neutral panel:text-white/60"><SearchX size={20} aria-hidden />Nada encontrado com esses filtros.</div>
        )}
      </div>
      {map.narrowed && (
        <div className="flex items-center justify-between gap-2 border-t border-ink/10 px-4 py-2 text-sm panel:border-white/10">
          <p role="status" className="tabular-nums text-neutral panel:text-white/60">{map.searching ? "Buscando em tudo" : `${view.matchCount.toLocaleString("pt-BR")} ${view.matchCount === 1 ? "item" : "itens"}`}{map.searchCapped && ". Há mais: escreva mais uma palavra."}</p>
          <button type="button" onClick={() => map.setFilters(EMPTY_GRAPH_FILTERS)} className={cn("inline-flex items-center gap-1 rounded-control px-2 py-1 font-medium focus-visible:outline-none focus-visible:ring-2", actionText, actionFocus)}><X size={14} aria-hidden />Limpar filtros</button>
        </div>
      )}
    </section>
  );
}
