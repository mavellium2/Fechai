"use client";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { SelectMenu } from "@/components/ui/select-menu";
import { CONVERSA_STAGES } from "./leadStatus";
export function ConversationFilters({ status, search, counts, agents = [], agentId = "", responsavel = "", units = [], unitId = "", allUnitsLabel = "Todas as unidades" }: { status: string; search: string; counts: { all: number; needsHuman: number; test: number }; agents?: { id: string; name: string }[]; agentId?: string; /** SEG-11: "eu" (Minhas) ou "sem" (Sem responsável). */ responsavel?: string; /** SEG-07: unidades que a pessoa pode escolher (só aparece com mais de uma). */ units?: { id: string; name: string }[]; unitId?: string; allUnitsLabel?: string }) {
  const router = useRouter();
  const href = (key: string, agent = agentId, who = "", unit = unitId) => { const params = new URLSearchParams({ status: key }); if (search) params.set("q", search); if (agent) params.set("agent", agent); if (who) params.set("responsavel", who); if (unit) params.set("unidade", unit); return `/conversas?${params}`; };
  const tab = (key: string, who: string) =>
    responsavel === who && (who || status === key) ? "page" : undefined;
  return (
    <div className="conversation-filters">
      <nav className="conversation-filter-tabs" aria-label="Filtros rápidos de conversas">
        <Link href={href("all")} aria-current={tab("all", "")}>Todas · {counts.all}</Link>
        <Link href={href("needs_human")} aria-current={tab("needs_human", "")}>Precisa de você · {counts.needsHuman}</Link>
        <Link href={href("all", agentId, "eu")} aria-current={tab("all", "eu")}>Minhas</Link>
        <Link href={href("all", agentId, "sem")} aria-current={tab("all", "sem")}>Sem responsável</Link>
      </nav>
      <div className="conversation-filter-more">
        {units.length > 1 && (
          <SelectMenu className="col-span-2" label="Filtrar por unidade" size="sm" value={unitId}
            onChange={unit => router.push(href(status, agentId, responsavel, unit))}
            options={[{ value: "", label: allUnitsLabel }, ...units.map(u => ({ value: u.id, label: u.name }))]} />
        )}
        <SelectMenu label="Filtrar por agente" size="sm" value={agentId}
          onChange={agent => router.push(href(status, agent, responsavel))}
          options={[{ value: "", label: "Todos os agentes" }, ...agents.map(a => ({ value: a.id, label: a.name }))]} />
        <SelectMenu size="sm" label="Filtrar conversas por situação" value={status === "all" ? "" : status}
          placeholder="Situação" onChange={key => router.push(href(key, agentId, responsavel))}
          options={CONVERSA_STAGES.map(s => ({
            value: s.key, label: s.key === "all" ? "Todas" : s.label, dot: s.dot,
            separatorBefore: s.separatorBefore, badge: s.key === "test" ? counts.test : undefined,
          }))} />
      </div>
    </div>
  );
}
