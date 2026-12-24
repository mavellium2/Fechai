"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { ArrowLeft, ChevronRight, Lock, RotateCcw, ShieldCheck, Unlock } from "lucide-react";
import { actionFocus, actionText } from "@/components/ui/action";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { dateTimeLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import { NEURAL_CATEGORY_BY_ID, type NeuralNode, type NeuralNodeDetail } from "@/modules/agent-intelligence/types";
import type { AgentMapState, NodeLink } from "./useAgentMap";

const muted = "text-neutral panel:text-white/65";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="text-sm font-medium text-ink panel:text-white">{title}</h3>
      <div className="mt-2">{children}</div>
    </section>
  );
}

/** Diz se o item pode sair da empresa e, quando é documento, deixa mudar isso. */
function CopyPolicy({ map, node, detail }: { map: AgentMapState; node: NeuralNode; detail: NeuralNodeDetail | null }) {
  const clonable = detail?.clonable ?? node.clonable;
  const reason = detail?.clonableReason ?? node.clonableReason;
  const documentId = detail?.reusableDocumentId;
  return (
    <div className={cn("rounded-control border p-3", clonable ? "border-success/35 bg-success/10" : "border-warn/35 bg-warn/10")}>
      <p className={cn("flex items-center gap-2 text-sm font-medium", clonable ? "text-emerald-700 panel:text-success" : "text-amber-800 panel:text-warn")}>
        {clonable ? <ShieldCheck size={16} aria-hidden /> : <Lock size={16} aria-hidden />}
        {clonable ? "Pode ir em cópias" : "Fica nesta empresa"}
      </p>
      {reason && <p className="mt-1 text-sm text-ink/80 panel:text-white/75">{reason}</p>}
      {documentId && detail.canToggleReusable && (
        <Button type="button" variant="action" size="sm" className="mt-3" loading={map.classifying} onClick={() => void map.classify(documentId, !detail.isReusable)}>
          {detail.isReusable ? <Lock size={14} aria-hidden /> : <Unlock size={14} aria-hidden />}
          {detail.isReusable ? "Manter só nesta empresa" : "Liberar para cópias"}
        </Button>
      )}
    </div>
  );
}

function Facts({ node, detail }: { node: NeuralNode; detail: NeuralNodeDetail | null }) {
  const created = detail?.createdAt ?? node.createdAt;
  const updated = detail?.updatedAt ?? node.updatedAt;
  const facts = [
    { label: "Origem", value: detail?.origin ?? node.origin },
    { label: "Uso", value: detail?.usageLabel },
    { label: "Criado em", value: created && dateTimeLabel(new Date(created)) },
    { label: "Atualizado em", value: updated && updated !== created && dateTimeLabel(new Date(updated)) },
    ...(detail?.metadata ?? []),
  ].filter((fact): fact is { label: string; value: string } => Boolean(fact.value));
  if (facts.length === 0) return null;
  return (
    <dl className="space-y-2 text-sm">
      {facts.map((fact) => (
        <div key={fact.label} className="flex justify-between gap-4">
          <dt className={cn("shrink-0", muted)}>{fact.label}</dt>
          <dd className="min-w-0 break-words text-right text-ink panel:text-white">{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Links({ links, onSelect }: { links: NodeLink[]; onSelect: (id: string) => void }) {
  if (links.length === 0) return null;
  const shown = links.slice(0, 20);
  return (
    <Section title="Tem relação com">
      <ul className="-mx-2">
        {shown.map(({ node, relation }) => (
          <li key={node.id}>
            <button type="button" onClick={() => onSelect(node.id)} className={cn("flex w-full items-center gap-2 rounded-control px-2 py-2 text-left text-sm text-ink transition-colors hover:bg-ink/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset panel:text-white/90 panel:hover:bg-white/5", actionFocus)}>
              <span className="min-w-0 flex-1 truncate">{node.label}</span>
              {relation && <span className={cn("shrink-0 text-xs", muted)}>{relation}</span>}
              <ChevronRight size={14} aria-hidden className="shrink-0 text-neutral panel:text-white/45" />
            </button>
          </li>
        ))}
      </ul>
      {links.length > shown.length && <p className={cn("mt-1 text-xs", muted)}>E mais {links.length - shown.length}.</p>}
    </Section>
  );
}

function DetailBody({ node, detail }: { node: NeuralNode; detail: NeuralNodeDetail | null }) {
  const content = detail?.fullContent || node.preview;
  return (
    <>
      {detail?.impactSummary && <p className="text-sm font-medium text-ink panel:text-white">{detail.impactSummary}</p>}
      {content && (
        <Section title="Conteúdo">
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-ink panel:text-white/85">{content}</p>
        </Section>
      )}
      {detail && detail.examples.length > 0 && (
        <Section title="Como os contatos perguntaram">
          <ul className="space-y-2">
            {detail.examples.map((example, index) => (
              <li key={index} className="text-sm"><p className={cn("text-xs", muted)}>{example.title}</p><p className="mt-1 text-ink panel:text-white/85">{example.snippet}</p></li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}

function ChangeHistory({ detail }: { detail: NeuralNodeDetail | null }) {
  if (!detail?.changeHistory.length) return null;
  return (
    <Section title="Mudanças">
      <ul className="space-y-2">
        {detail.changeHistory.map((change) => (
          <li key={change.id} className="text-sm">
            <p className="text-ink panel:text-white/90">{change.label}</p>
            <p className={cn("text-xs", muted)}>{dateTimeLabel(new Date(change.occurredAt))}{change.actor && `, por ${change.actor}`}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** Detalhes do item aberto. O que o mapa já sabe aparece na hora; o resto chega depois. */
export function NodeInspectorPanel({ map, node }: { map: AgentMapState; node: NeuralNode }) {
  const { detail, links, select } = map;
  const category = NEURAL_CATEGORY_BY_ID[node.categoryId];
  const title = detail?.title ?? node.label;
  const heading = useRef<HTMLHeadingElement>(null);
  // O detalhe troca de lugar com a lista: sem isto o foco do teclado se perderia.
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  return (
    <aside aria-label={`Detalhes de ${title}`} className="flex h-full flex-col overflow-hidden rounded-surface border border-ink/10 bg-white panel:border-white/10 panel:bg-white/5">
      <header className="border-b border-ink/10 p-4 panel:border-white/10">
        <button type="button" onClick={() => { map.setOpenCategory(node.categoryId); select(null); }} className={cn("-ml-1 inline-flex items-center gap-1.5 rounded-control px-1 py-1 text-sm font-medium focus-visible:outline-none focus-visible:ring-2", actionText, actionFocus)}>
          <ArrowLeft size={16} aria-hidden />{category.shortLabel}
        </button>
        <h2 ref={heading} tabIndex={-1} className="mt-2 break-words font-display text-base font-semibold leading-snug text-ink focus:outline-none panel:text-white">{title}</h2>
      </header>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4">
        <p className={cn("text-sm leading-relaxed", muted)}>{detail?.description || node.description || node.subtitle || category.description}</p>
        {node.kind === "item" && <CopyPolicy map={map} node={node} detail={detail} />}
        {map.loadingDetail && <div role="status" aria-label="Carregando detalhes" className="space-y-2"><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-4/5" /><Skeleton className="h-20 w-full" /></div>}
        {map.detailFailed && (
          <div role="alert" className="text-sm text-ink panel:text-white">
            <p>Não foi possível carregar os detalhes.</p>
            <Button type="button" variant="action" size="sm" className="mt-2" onClick={map.retryDetail}><RotateCcw size={14} aria-hidden />Tentar de novo</Button>
          </div>
        )}
        {!map.loadingDetail && <DetailBody node={node} detail={detail} />}
        <Facts node={node} detail={detail} />
        <Links links={links} onSelect={select} />
        <ChangeHistory detail={detail} />
      </div>
    </aside>
  );
}
