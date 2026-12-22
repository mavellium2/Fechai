"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { Check, ChevronRight, Plus, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { IntegrationState } from "@/modules/integrations/overview";

export type DirectoryItem = {
  id: string;
  name: string;
  description: string;
  category: Category;
  href: string;
  icon: ReactNode;
  state: IntegrationState | null;
  detail?: string;
  /** Sem botão: o usuário não liga sozinho. */
  actionable: boolean;
};

export const CATEGORY_LABELS = {
  canais: { label: "Canais", title: "Canais de atendimento", hint: "Onde seus clientes falam com o agente." },
  agendas: { label: "Agendas", title: "Agendas", hint: "Onde os horários marcados são gravados e conferidos." },
  crm: { label: "CRM", title: "CRM e gestão", hint: "Sistemas que recebem os leads e agendamentos." },
} as const;
export type Category = keyof typeof CATEGORY_LABELS;
const ORDER: Category[] = ["canais", "agendas", "crm"];
const FILTERS = ["todas", "conectadas", ...ORDER] as const;
type Filter = (typeof FILTERS)[number];
const FILTER_LABEL = (f: Filter) => (f === "todas" ? "Todas" : f === "conectadas" ? "Conectadas" : CATEGORY_LABELS[f].label);
/** Atenção primeiro, depois conectadas, depois o resto. */
const RANK: Record<string, number> = { attention: 0, connected: 1, disconnected: 2, disabled: 3 };

/** Diretório de integrações: busca, filtros e uma grade uniforme de cartões clicáveis. */
export function IntegrationsDirectory({ items }: { items: DirectoryItem[] }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("todas");

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === "conectadas" && item.state !== "connected" && item.state !== "attention") return false;
      if (filter !== "todas" && filter !== "conectadas" && item.category !== filter) return false;
      return !term || `${item.name} ${item.description} ${CATEGORY_LABELS[item.category].title}`.toLowerCase().includes(term);
    }).sort((a, b) => (RANK[a.state ?? "disabled"] ?? 3) - (RANK[b.state ?? "disabled"] ?? 3));
  }, [items, query, filter]);

  const connected = items.filter((i) => i.state === "connected" || i.state === "attention").length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[16rem] flex-1 sm:max-w-sm">
          <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/50" />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar integração"
            aria-label="Buscar integração"
            className="pl-9"
          />
        </div>
        <div role="group" aria-label="Filtrar por categoria" className="flex flex-wrap gap-2">
          {FILTERS.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={filter === name}
              onClick={() => setFilter(name)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris",
                filter === name
                  ? "border-white/40 bg-white/15 text-white"
                  : "border-white/15 text-white/65 hover:border-white/30 hover:text-white",
              )}
            >
              {FILTER_LABEL(name)}
              {name === "conectadas" && connected > 0 && <span className="ml-1.5 text-white/50">{connected}</span>}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="rounded-card border border-white/10 px-5 py-10 text-center text-sm text-white/60">
          Nenhuma integração encontrada{query ? ` para “${query.trim()}”` : ""}.
        </p>
      ) : filter === "conectadas" || query.trim() ? (
        <Grid items={visible} />
      ) : (
        <div className="space-y-8">
          {ORDER.map((category) => {
            const group = visible.filter((item) => item.category === category);
            if (group.length === 0) return null;
            const { title, hint } = CATEGORY_LABELS[category];
            return (
              <section key={category} id={category === "agendas" ? "agenda" : undefined} aria-labelledby={`grupo-${category}`} className="scroll-mt-6 space-y-3">
                <div>
                  <h2 id={`grupo-${category}`} className="font-display text-lg font-semibold text-white">{title}</h2>
                  <p className="text-xs text-white/55">{hint}</p>
                </div>
                <Grid items={group} />
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Grid({ items }: { items: DirectoryItem[] }) {
  return (
    <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {items.map((item) => <li key={item.id}><DirectoryCard item={item} /></li>)}
    </ul>
  );
}

function DirectoryCard({ item }: { item: DirectoryItem }) {
  const on = item.state === "connected";
  const warn = item.state === "attention";
  const unavailable = !item.actionable && item.state === "disabled";
  return (
    <Link
      href={item.href}
      className="group flex h-full items-center gap-4 rounded-card border border-white/10 bg-white/[0.03] p-4 transition-colors hover:border-white/25 hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris"
    >
      <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06]">
        {item.icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-white">{item.name}</span>
        <span className="mt-0.5 line-clamp-2 block text-xs text-white/60">{item.description}</span>
        {(item.detail || warn || unavailable) && (
          <span className={cn("mt-1 block text-xs", warn ? "text-warn" : "text-white/45")}>
            {item.detail ?? (warn ? "Precisa de atenção" : "Indisponível")}
          </span>
        )}
      </span>
      <span className="shrink-0">
        {on || warn ? (
          <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium", warn ? "bg-warn/15 text-warn" : "bg-success/15 text-success")}>
            <Check size={12} aria-hidden />{warn ? "Atenção" : "Conectado"}
          </span>
        ) : unavailable ? (
          <ChevronRight size={16} aria-hidden className="text-white/40" />
        ) : (
          <span className="inline-flex size-8 items-center justify-center rounded-full border border-white/20 text-white/80 transition-colors group-hover:border-white/50 group-hover:text-white" title={item.state === "disabled" ? "Ativar" : "Conectar"}>
            <Plus size={16} aria-hidden /><span className="sr-only">{item.state === "disabled" ? "Ativar" : "Conectar"} {item.name}</span>
          </span>
        )}
      </span>
    </Link>
  );
}
