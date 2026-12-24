import Link from "next/link";
import { ArrowRight, Copy, History, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import type { AdminCloneHistoryItem } from "@/modules/agent-intelligence/types";
import { CLONE_CATEGORY_LABEL } from "@/modules/agent-intelligence/clone-policy";

const when = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function Side({ name, tenant, agentId }: { name: string; tenant: string; agentId: string | null }) {
  return (
    <span className="min-w-0">
      {agentId
        ? <Link href={`/admin/agentes/${agentId}/inteligencia`} className="rounded-control font-medium text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-ink panel:text-white panel:focus-visible:ring-signal">{name}</Link>
        : <span className="font-medium text-ink panel:text-white">{name} <span className="font-normal text-neutral panel:text-white/55">(excluído)</span></span>}
      <span className="block truncate text-sm text-neutral panel:text-white/60">{tenant}</span>
    </span>
  );
}

function HistoryRow({ item }: { item: AdminCloneHistoryItem }) {
  // Os documentos entram no fim, com a quantidade.
  const categories = item.selectedCategories.filter((id) => id !== "knowledge").map((id) => CLONE_CATEGORY_LABEL[id as keyof typeof CLONE_CATEGORY_LABEL] ?? id);
  return (
    <li className="space-y-3 px-4 py-4 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="flex min-w-0 flex-col items-start gap-x-4 gap-y-2 sm:flex-row sm:items-center">
          <Side name={item.sourceAgentName} tenant={item.sourceTenantName} agentId={item.sourceAgentId} />
          <ArrowRight size={16} role="img" aria-label="copiado para" className="shrink-0 rotate-90 text-neutral sm:rotate-0 panel:text-white/50" />
          <Side name={item.targetAgentName} tenant={item.destinationTenantName} agentId={item.targetAgentId} />
        </div>
        <p className="text-sm text-neutral panel:text-white/60">
          <time dateTime={item.createdAt}>{when(item.createdAt)}</time>{item.actorEmail && <span className="block truncate">{item.actorEmail}</span>}
        </p>
      </div>
      <p className="text-sm text-neutral panel:text-white/70">
        Levou {new Intl.ListFormat("pt-BR").format([...categories.map((label) => label.toLowerCase()), item.documentsCloned > 0 ? plural(item.documentsCloned, "documento", "documentos") : "nenhum documento"])}.
      </p>
      {item.warningsCount > 0 && (
        <p className="flex items-center gap-2 text-sm text-amber-800 panel:text-warn">
          <TriangleAlert size={14} aria-hidden />{plural(item.warningsCount, "aviso nesta cópia", "avisos nesta cópia")}
        </p>
      )}
    </li>
  );
}

export function CloneHistory({ items, total, onStart }: { items: AdminCloneHistoryItem[]; total: number; onStart: () => void }) {
  if (items.length === 0) {
    return (
      <div className="rounded-surface border border-ink/10 bg-white panel:border-white/10 panel:bg-white/5">
        <EmptyState
          icon={History} title="Nenhuma cópia feita ainda" description="Cada cópia fica registrada aqui, com origem, destino, o que foi levado e quem fez."
          action={<Button type="button" variant="action" onClick={onStart}><Copy size={16} aria-hidden />Copiar um agente</Button>}
        />
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-ink/10 rounded-surface border border-ink/10 bg-white panel:divide-white/10 panel:border-white/10 panel:bg-white/5">
        {items.map((item) => <HistoryRow key={item.id} item={item} />)}
      </ul>
      {total > items.length && <p className="text-sm text-neutral panel:text-white/60">Mostrando as {items.length} cópias mais recentes de {total}.</p>}
    </div>
  );
}
