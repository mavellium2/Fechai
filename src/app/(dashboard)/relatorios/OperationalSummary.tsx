import { CalendarCheck2, MessagesSquare, Percent, UsersRound } from "lucide-react";
import { InfoHint } from "@/components/ui/info-hint";
import type { PeriodKpis } from "@/modules/reports/service";
import { formatCount } from "@/modules/reports/monthly-format";

function Change({ value, previous, points = false }: { value: number; previous: number; points?: boolean }) {
  const delta = value - previous;
  const direction = delta > 0 ? "↑" : delta < 0 ? "↓" : "=";
  return (
    <span className={`whitespace-nowrap text-xs font-medium tabular-nums ${delta > 0 ? "text-success" : delta < 0 ? "text-warn" : "text-neutral panel:text-white/65"}`}>
      <span aria-hidden>{direction}</span>
      <span className="sr-only">{delta > 0 ? "Aumento de" : delta < 0 ? "Queda de" : "Sem mudança"}</span>
      {delta !== 0 && ` ${formatCount(Math.abs(delta))}${points ? " p.p." : ""}`}
      <span className="sr-only"> em relação ao período anterior</span>
    </span>
  );
}

export function MessageTotals({ kpis: k }: { kpis: PeriodKpis }) {
  return <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm tabular-nums">
    {(["inbound", "outbound"] as const).map(key => <span key={key}>
      <strong>{formatCount(k[key])}</strong> {key === "inbound" ? "recebidas" : "enviadas"}{" "}
      {k.prev && <Change value={k[key]} previous={k.prev[key]} />}
    </span>)}
  </div>;
}

export function OperationalSummary({ kpis: k }: { kpis: PeriodKpis }) {
  const prev = k.prev;
  const metrics = [
    {
      label: "Leads novos", value: k.leads, before: prev?.leads, Icon: UsersRound,
      about: "Contatos criados no período, inclusive por iniciativa da equipe. Inclui todas as origens.",
      detail: "Leads quentes agora", count: k.hotLeads,
    },
    {
      label: "Contatos atendidos", value: k.attendedContacts, before: prev?.attendedContacts, Icon: MessagesSquare,
      about: "Contatos que escreveram e receberam resposta do agente ou da equipe no período, mesmo que a conversa tenha começado antes.",
      detail: "Contatos que escreveram", count: k.conversations, priorCount: prev?.conversations,
    },
    {
      label: "Taxa de resposta", value: Math.round(k.responseRate * 100), Icon: Percent,
      before: prev ? Math.round(prev.responseRate * 100) : undefined, percent: true,
      about: "Parcela dos contatos que escreveram e receberam resposta no período. A variação é em pontos percentuais.",
      detail: "Precisam de você agora", count: k.needsHuman,
    },
    {
      label: "Agendamentos criados", value: k.scheduled, before: prev?.scheduled, Icon: CalendarCheck2,
      about: "Agendamentos criados no período, exceto cancelados. As avaliações agendadas pelo agente seguem as regras da revisão mensal quando o mês está completo.",
      detail: "Avaliações pelo agente", count: k.evaluations, priorCount: prev?.evaluations,
    },
  ];
  return (
    <section aria-label="Indicadores do período" className="@container space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-1">
        <h2 className="font-display text-lg font-semibold">Visão geral</h2>
        {prev && <p className="text-xs text-neutral panel:text-white/65">Variação em relação ao período anterior</p>}
      </div>
      <div className="grid gap-3 @min-[20rem]:grid-cols-2 @min-[64rem]:grid-cols-4">
        {metrics.map(({ Icon, ...metric }) => (
          <div key={metric.label} className="flex min-w-0 flex-col rounded-surface border border-ink/10 bg-white p-3 @min-[32rem]:p-4 panel:border-white/10 panel:bg-white/5">
            <div className="flex min-h-9 items-center gap-1.5 text-sm font-medium leading-tight @min-[32rem]:min-h-5">
              <Icon size={17} aria-hidden className="hidden shrink-0 @min-[32rem]:block text-neutral panel:text-white/65" />
              {metric.label}
              <InfoHint label={metric.label}>{metric.about}</InfoHint>
            </div>
            <div className="mt-auto flex flex-wrap items-baseline gap-x-3 pt-2 pb-3">
              <strong className="font-display text-2xl @min-[32rem]:text-3xl font-semibold tabular-nums">
                {formatCount(metric.value)}{metric.percent && "%"}
              </strong>
              {metric.before !== undefined && <Change value={metric.value} previous={metric.before} points={metric.percent} />}
            </div>
            <div className="flex flex-col items-start gap-y-1 border-t @min-[32rem]:flex-row @min-[32rem]:flex-wrap @min-[32rem]:items-center @min-[32rem]:justify-between @min-[32rem]:gap-x-2 border-ink/10 pt-3 text-xs panel:border-white/10">
              <span className="text-neutral panel:text-white/65 min-h-8 @min-[32rem]:min-h-0">{metric.detail}</span>
              <span className="whitespace-nowrap font-semibold tabular-nums">{formatCount(metric.count)}{" "}
                {metric.priorCount !== undefined && <Change value={metric.count} previous={metric.priorCount} />}
              </span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
