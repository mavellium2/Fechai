import { Cpu, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AgentIntelligenceGraph } from "@/modules/agent-intelligence/types";

type Fact = { label: string; value: string; note?: string };
const count = (value: number) => value.toLocaleString("pt-BR");
const plural = (value: number, one: string, many: string) => `${count(value)} ${value === 1 ? one : many}`;

/** Do mais ao menos importante: na faixa, o que não cabe fica só na ficha. */
export function techFacts({ tech, metrics, nodes, edges }: Pick<AgentIntelligenceGraph, "tech" | "metrics" | "nodes" | "edges">): Fact[] {
  const links = edges.filter((edge) => edge.kind !== "hierarchy").length;
  return [
    { label: "Modelo de IA", value: tech.model },
    { label: "Trechos indexados", value: count(tech.chunks), note: "Pedaços de documento prontos para a busca" },
    { label: "Consultas à base", value: count(tech.retrievals), note: "Vezes em que um documento entrou na resposta" },
    { label: "Ações executadas", value: count(tech.toolRuns), note: `${tech.tools.active} de ${tech.tools.total} habilidades ligadas` },
    { label: "Conexões ativas", value: `${tech.channels.active}/${tech.channels.total}` },
    { label: "Conversas", value: count(metrics.totalConversations) },
    { label: "Instruções", value: plural(tech.promptChars, "caractere", "caracteres"), note: tech.promptVersions > 0 ? plural(tech.promptVersions, "versão guardada", "versões guardadas") : undefined },
    { label: "Modelo de busca", value: tech.embeddingModel ?? "Não configurado", note: tech.embeddingModel ? `Vetores de ${count(tech.embeddingDims)} dimensões` : undefined },
    { label: "Rede", value: plural(nodes.filter((node) => node.kind === "item").length, "nó", "nós"), note: plural(links, "relação entre itens", "relações entre itens") },
    ...(tech.mcpTokens > 0 ? [{ label: "Acessos MCP", value: count(tech.mcpTokens) }] : []),
  ];
}

export function TechStrip({ facts, enabled, open, onToggle }: { facts: Fact[]; enabled: boolean; open: boolean; onToggle: () => void }) {
  return (
    <div className="flex h-14 shrink-0 items-center gap-4 border-b px-4 panel:border-white/10">
      <p className="flex shrink-0 items-center gap-2 text-sm font-medium panel:text-white">
        <span aria-hidden className={cn("h-2 w-2 rounded-full", enabled ? "bg-success" : "bg-neutral")} />{enabled ? "Ligado" : "Desligado"}
      </p>
      <dl className="flex h-10 min-w-0 flex-1 flex-wrap gap-x-6 overflow-hidden">
        {facts.map((fact) => (
          <div key={fact.label} className="flex h-10 max-w-full flex-col justify-center">
            <dt className="truncate text-xs panel:text-white/60">{fact.label}</dt>
            <dd className="truncate font-mono text-sm tabular-nums panel:text-white">{fact.value}</dd>
          </div>
        ))}
      </dl>
      <button type="button" aria-expanded={open} onClick={onToggle} className="inline-flex h-8 shrink-0 items-center gap-2 rounded-control border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white panel:border-white/20 panel:text-white panel:hover:bg-white/10">
        <Cpu size={14} aria-hidden /><span className="max-sm:sr-only">Ficha técnica</span>
      </button>
    </div>
  );
}

export function TechPanel({ facts, onClose }: { facts: Fact[]; onClose: () => void }) {
  return (
    <section aria-label="Ficha técnica" className="absolute inset-y-3 right-3 z-30 flex w-72 max-w-[calc(100%-1.5rem)] flex-col rounded-surface border shadow-xl panel:border-white/15 panel:bg-[#161a24]">
      <header className="flex items-center justify-between border-b px-4 py-3 panel:border-white/10">
        <h2 className="font-display text-base font-semibold panel:text-white">Ficha técnica</h2>
        <button type="button" aria-label="Fechar a ficha técnica" onClick={onClose} className="rounded-control p-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white panel:text-white/70 panel:hover:text-white"><X size={16} aria-hidden /></button>
      </header>
      <dl className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {facts.map((fact) => (
          <div key={fact.label}>
            <dt className="text-xs panel:text-white/60">{fact.label}</dt>
            <dd className="mt-0.5 break-words font-mono text-sm tabular-nums panel:text-white">{fact.value}</dd>
            {fact.note && <dd className="mt-0.5 text-xs panel:text-white/60">{fact.note}</dd>}
          </div>
        ))}
      </dl>
    </section>
  );
}
