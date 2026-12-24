"use client";

import { useState } from "react";
import { Building2, KeyRound, Plus, SearchX, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterPills } from "@/components/ui/filter-pills";
import { ListSection, listRow } from "@/components/ui/list-section";
import { SearchField } from "@/components/ui/search-field";
import { cn } from "@/lib/utils";
import { groupByCompany, matchesToken, visibleTokens, type TokenFilter, type TokenRow } from "./mcp-list";
import { RevokeMcpTokenButton } from "./RevokeMcpTokenButton";

const FILTERS: { value: TokenFilter; label: string }[] = [
  { value: "all", label: "Todos" },
  { value: "active", label: "Ativos" },
  { value: "expired", label: "Vencidos" },
  { value: "revoked", label: "Revogados" },
];
const SCOPE: Record<string, string> = { read: "Lê", simulate: "Simula", propose: "Propõe" };
const card = "rounded-surface border border-ink/10 bg-white panel:border-white/10 panel:bg-white/5";
const muted = "text-neutral panel:text-white/65";
const plural = (count: number, one: string, many: string) => `${count.toLocaleString("pt-BR")} ${count === 1 ? one : many}`;

/** O retrato em uma frase, como nas telas de agentes e perguntas. */
function Summary({ rows }: { rows: TokenRow[] }) {
  const active = rows.filter((row) => row.state === "active");
  const soon = active.filter((row) => row.expiresSoon).length;
  const strong = "font-medium tabular-nums text-ink panel:text-white";
  return (
    <p className="max-w-prose text-base leading-relaxed text-neutral panel:text-white/70">
      {active.length === 0 ? "Nenhum token ativo. Nenhuma ferramenta acessa os agentes agora." : (
        <><span className={strong}>{plural(active.length, "token ativo", "tokens ativos")}</span> em {plural(new Set(active.map((row) => row.tenantId)).size, "empresa", "empresas")}.{soon > 0 && <> <span className={strong}>{plural(soon, "vence", "vencem")}</span> nos próximos 7 dias.</>}</>
      )}
    </p>
  );
}

function Token({ token }: { token: TokenRow }) {
  return (
    <li className={listRow}>
      <div className="min-w-0 flex-[1_1_16rem]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="break-words font-medium text-ink panel:text-white">{token.label}</span>
          {token.state === "expired" && <Badge tone="warn">Vencido</Badge>}
          {token.state === "revoked" && <Badge tone="neutral">Revogado</Badge>}
        </div>
        <p className={cn("mt-1 text-sm", muted)}>
          <span className="font-mono text-xs">{token.prefix}…</span> · {token.scopes.map((scope) => SCOPE[scope] ?? scope).join(", ")}{token.createdBy && <span className="break-all"> · criado por {token.createdBy}</span>}
        </p>
      </div>
      <p className={cn("flex flex-wrap gap-x-4 gap-y-1 text-sm tabular-nums", muted)}>
        <span>{token.lastUse}</span>
        <span className={cn(token.expiresSoon && "font-medium text-amber-800 panel:text-warn")}>{token.expiry}</span>
      </p>
      {token.state === "active" && <RevokeMcpTokenButton tenantId={token.tenantId} tokenId={token.id} label={token.label} />}
    </li>
  );
}

/** Tokens por empresa, com a mesma montagem das listas de agentes e perguntas. */
export function TokenList({ rows, onCreate }: { rows: TokenRow[]; onCreate: () => void }) {
  const [filter, setFilter] = useState<TokenFilter>(() => (rows.some((row) => row.state === "active") ? "active" : "all"));
  const [search, setSearch] = useState("");
  if (rows.length === 0) {
    return (
      <div className={card}>
        <EmptyState
          icon={KeyRound} title="Nenhuma ferramenta conectada" description="Crie um token para uma ferramenta de IA ler, testar ou sugerir melhorias nos agentes de uma empresa."
          action={<Button type="button" variant="action" onClick={onCreate}><Plus size={16} aria-hidden />Criar token</Button>}
        />
      </div>
    );
  }
  const groups = groupByCompany(visibleTokens(rows, filter, search));
  return (
    <div className="space-y-6">
      <Summary rows={rows} />
      <div className="space-y-3">
        <SearchField value={search} onChange={setSearch} label="Buscar tokens" placeholder="Buscar por nome, empresa ou quem criou" />
        <FilterPills label="Filtrar por situação" value={filter} onChange={setFilter} options={FILTERS.map((option) => ({ ...option, count: rows.filter((row) => matchesToken(row, option.value)).length }))} />
      </div>
      {groups.length === 0 ? (
        <div className={card}>
          <EmptyState icon={SearchX} title="Nenhum token com esses filtros" description="Tente outro termo ou volte a mostrar todos." action={<Button type="button" variant="action" onClick={() => { setFilter("all"); setSearch(""); }}><X size={16} aria-hidden />Limpar filtros</Button>} />
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map((group) => (
            <ListSection key={group.tenantId} label={group.tenantName} icon={Building2} title={group.tenantName} subtitle={group.rows[0].tenantActive ? undefined : "Empresa suspensa: os tokens não funcionam"} aside={plural(group.rows.length, "token", "tokens")}>
              {group.rows.map((token) => <Token key={token.id} token={token} />)}
            </ListSection>
          ))}
        </div>
      )}
    </div>
  );
}
