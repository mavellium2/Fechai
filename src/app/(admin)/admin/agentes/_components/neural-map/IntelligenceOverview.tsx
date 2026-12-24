import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { actionFocus } from "@/components/ui/action";
import { InfoHint } from "@/components/ui/info-hint";
import { dateLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { NeuralDashboardMetrics } from "@/modules/agent-intelligence/types";

const number = (value: number) => value.toLocaleString("pt-BR");
const plural = (count: number, one: string, many: string) => `${number(count)} ${count === 1 ? one : many}`;
const muted = "text-neutral panel:text-white/65";
const surface = "rounded-surface border border-ink/10 bg-white panel:border-white/10 panel:bg-white/5";

type Row = { id: string; title: string; aside: string; onOpen: () => void };

function Fact({ label, about, children }: { label: string; about?: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 px-4 py-3 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-6 sm:px-6">
      <dt className={cn("flex items-center gap-1.5 text-sm", muted)}>{label}{about && <InfoHint label={label}>{about}</InfoHint>}</dt>
      <dd className="text-sm tabular-nums text-ink panel:text-white">{children}</dd>
    </div>
  );
}

function Rows({ title, empty, rows }: { title: string; empty: string; rows: Row[] }) {
  return (
    <section className={cn(surface, "overflow-hidden")}>
      <h2 className="px-4 py-4 font-display text-base font-semibold text-ink sm:px-6 panel:text-white">{title}</h2>
      {rows.length === 0 ? <p className={cn("border-t border-ink/10 px-4 py-6 text-sm sm:px-6 panel:border-white/10", muted)}>{empty}</p> : (
        <ul className="divide-y divide-ink/10 border-t border-ink/10 panel:divide-white/10 panel:border-white/10">
          {rows.map((row) => (
            <li key={row.id}>
              <button type="button" onClick={row.onOpen} className={cn("flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-ink transition-colors hover:bg-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset sm:px-6 panel:text-white panel:hover:bg-white/5", actionFocus)}>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2">{row.title}</span>
                  <span className={cn("mt-0.5 block text-xs tabular-nums", muted)}>{row.aside}</span>
                </span>
                <ChevronRight size={14} aria-hidden className="shrink-0 text-neutral panel:text-white/45" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Resumo do agente em frases. Cada linha das listas leva ao item no mapa. */
export function IntelligenceOverview({ metrics, onOpenNode }: { metrics: NeuralDashboardMetrics; onOpenNode: (nodeId: string) => void }) {
  const rating = metrics.avgSatisfactionRating;
  return (
    <div className="space-y-6">
      <dl className={cn(surface, "divide-y divide-ink/10 panel:divide-white/10")}>
        <Fact label="Conversas">{metrics.totalConversations > 0 ? `${number(metrics.totalConversations)} desde o começo` : "Ainda não atendeu ninguém"}</Fact>
        <Fact label="Conhecimento">{plural(metrics.totalKnowledge, "documento ou resposta", "documentos e respostas")}, {metrics.reusableKnowledge === 0 ? "nenhum liberado para cópias" : `${number(metrics.reusableKnowledge)} ${metrics.reusableKnowledge === 1 ? "liberado" : "liberados"} para cópias`}</Fact>
        <Fact label="Habilidades">{number(metrics.activeTools)} de {number(metrics.availableTools)} ligadas</Fact>
        <Fact label="Aprendizado" about="Dúvidas respondidas, perguntas ensinadas, correções aplicadas e o que veio de campanhas.">{metrics.totalLearnings > 0 ? plural(metrics.totalLearnings, "coisa aprendida com o uso", "coisas aprendidas com o uso") : "Nada aprendido com o uso ainda"}</Fact>
        <Fact label="Dúvidas sem resposta">{metrics.openKnowledgeGaps > 0 ? <span className="font-medium text-amber-800 panel:text-warn">{plural(metrics.openKnowledgeGaps, "esperando alguém responder", "esperando alguém responder")}</span> : "Nenhuma"}</Fact>
        <Fact label="Satisfação">{rating === null ? "Nenhuma avaliação ainda" : `Nota ${rating.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} de 5, em ${plural(metrics.satisfactionCount, "avaliação", "avaliações")}`}</Fact>
      </dl>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Rows
          title="O que ele mais consulta" empty="Nenhum documento foi usado em conversas ainda."
          rows={metrics.topUsedKnowledge.map((doc) => ({ id: doc.id, title: doc.title, aside: `Usado ${plural(doc.retrievalCount, "vez", "vezes")}`, onOpen: () => onOpenNode(doc.nodeId) }))}
        />
        <Rows
          title="O que entrou por último" empty="Documentos novos e dúvidas respondidas aparecem aqui."
          rows={metrics.recentLearnings.map((item) => ({ id: item.id, title: item.title, aside: dateLabel(new Date(item.createdAt)), onOpen: () => onOpenNode(item.nodeId) }))}
        />
      </div>
    </div>
  );
}
