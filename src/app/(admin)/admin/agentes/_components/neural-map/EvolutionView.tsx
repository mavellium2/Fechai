"use client";

import { useRef, useState } from "react";
import { ChevronRight, History } from "lucide-react";
import { actionFocus } from "@/components/ui/action";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { dateTimeLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { EvolutionEvent, EvolutionTimelinePoint } from "@/modules/agent-intelligence/types";
import { EvolutionChart } from "./EvolutionChart";
import { EVOLUTION_SERIES, monthKeyOf, monthTitle } from "./evolution-chart";

const PAGE = 15;
const card = "rounded-surface border border-ink/10 bg-white panel:border-white/10 panel:bg-white/5";
const heading = "font-display text-base font-semibold text-ink panel:text-white";
const muted = "text-neutral panel:text-white/60";

function EventRow({ event, onOpen }: { event: EvolutionEvent; onOpen: (() => void) | null }) {
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block break-words text-sm font-medium text-ink panel:text-white">{event.title}</span>
        <span className={cn("mt-1 block break-words text-sm", muted)}>{event.description}</span>
        <span className={cn("mt-1 block text-xs tabular-nums", muted)}>{dateTimeLabel(new Date(event.occurredAt))}{event.actor && `, por ${event.actor}`}</span>
      </span>
    </>
  );
  const row = "flex w-full items-start gap-3 px-4 py-4 text-left sm:px-6";
  // Só vira botão o que está no mapa: link que não leva a lugar nenhum frustra.
  if (!onOpen) return <div className={row}>{body}</div>;
  return (
    <button type="button" onClick={onOpen} className={cn(row, "transition-colors hover:bg-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset panel:hover:bg-white/5", actionFocus)}>
      {body}<ChevronRight size={16} aria-hidden className="mt-0.5 shrink-0 text-neutral panel:text-white/45" />
    </button>
  );
}

/** Como o agente mudou: contagem por mês e os últimos acontecimentos, que seguem o mês escolhido no gráfico. */
export function EvolutionView({ series, events, generatedAt, nodeIds, onOpenNode }: { series: EvolutionTimelinePoint[]; events: EvolutionEvent[]; generatedAt: string; nodeIds: ReadonlySet<string>; onOpenNode: (nodeId: string) => void }) {
  const [shown, setShown] = useState(PAGE);
  const [month, setMonth] = useState<string | null>(null);
  const listTitle = useRef<HTMLHeadingElement>(null);
  if (series.length === 0) {
    return <div className={card}><EmptyState icon={History} title="Este agente ainda não mudou" description="Documentos novos, dúvidas respondidas e ajustes no agente aparecem aqui." /></div>;
  }
  const listed = month ? events.filter((event) => monthKeyOf(event.occurredAt) === month) : events;
  const point = series.find((item) => item.periodKey === month);
  const counted = point ? EVOLUTION_SERIES.reduce((sum, item) => sum + point[item.key], 0) : 0;

  function pickMonth(next: string | null) {
    setMonth(next);
    setShown(PAGE);
  }
  function clearMonth() {
    pickMonth(null);
    // O botão some junto com o filtro; sem isto o foco do teclado voltaria ao topo da página.
    listTitle.current?.focus();
  }

  return (
    <div className="space-y-6">
      <section className={cn(card, "p-4 sm:p-6")}>
        <EvolutionChart points={series} currentKey={monthKeyOf(generatedAt)} pinned={month} onPin={pickMonth} />
      </section>
      {(events.length > 0 || month) && (
        <section className={cn(card, "overflow-hidden")}>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-4 sm:px-6">
            <div>
              <h2 ref={listTitle} tabIndex={-1} className={cn(heading, "focus:outline-none")}>{month ? `Acontecimentos de ${monthTitle(month)}` : "Últimos acontecimentos"}</h2>
              {/* A contagem do gráfico é completa; a lista traz só os itens que vieram com a página. */}
              {listed.length > 0 && listed.length < counted && <p className={cn("mt-1 text-sm", muted)}>{listed.length} de {counted.toLocaleString("pt-BR")} registros do mês.</p>}
            </div>
            {month && <Button type="button" variant="action" size="sm" onClick={clearMonth}>Ver todos os meses</Button>}
          </div>
          {listed.length === 0 && <p className={cn("border-t border-ink/10 px-4 py-6 text-sm panel:border-white/10 sm:px-6", muted)}>{counted === 0 ? "Nada mudou neste mês." : "Os detalhes deste mês não estão nesta lista, que traz só parte dos registros. A contagem do gráfico está completa."}</p>}
          {listed.length > 0 && (
            <ol className="divide-y divide-ink/10 border-t border-ink/10 panel:divide-white/10 panel:border-white/10">
              {listed.slice(0, shown).map((event) => <li key={event.id}><EventRow event={event} onOpen={nodeIds.has(event.nodeId) ? () => onOpenNode(event.nodeId) : null} /></li>)}
            </ol>
          )}
          {listed.length > shown && (
            <div className="border-t border-ink/10 p-4 text-center panel:border-white/10"><Button type="button" variant="action" size="sm" onClick={() => setShown((count) => count + PAGE)}>Mostrar mais</Button></div>
          )}
        </section>
      )}
    </div>
  );
}
