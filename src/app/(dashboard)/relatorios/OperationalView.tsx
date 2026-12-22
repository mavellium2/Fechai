import { HorizontalBars } from "@/components/charts/HorizontalBars";
import { Card, CardTitle } from "@/components/ui/card";
import { noShowReport } from "@/modules/reports/no-shows";
import { computePeriodReport, type ReportRange } from "@/modules/reports/service";
import type { UnitScope } from "@/modules/units/units";
import { ChartPanel } from "./ChartPanel";
import { ContactContextSummary } from "./ContactContextSummary";
import { LeadReconciliationCard } from "./LeadReconciliationCard";
import { MessageTotals, OperationalSummary } from "./OperationalSummary";
import { StatusBreakdown } from "./StatusBreakdown";

type OperationalProps = {
  tenantId: string;
  range: ReportRange;
  units: UnitScope | null;
};

/** Visão operacional: indicadores do período e gráficos. */
export async function OperationalView({ tenantId, range, units }: OperationalProps) {
  const report = await computePeriodReport(tenantId, range, units?.ids ? { units } : {});
  return <div className="min-w-0 space-y-4">
    <OperationalSummary kpis={report.kpis} />
    <div className="grid gap-4 lg:grid-cols-2">
      <ChartPanel
        variant="flow"
        summary={<MessageTotals kpis={report.kpis} />}
        title="Fluxo de mensagens"
        hint="Mensagens recebidas e enviadas ao longo do período."
        flow={report.flow}
      />
      <ChartPanel
        variant="results"
        title="Leads e agendamentos"
        summary={<p className="text-sm">Por data de criação, sem agendamentos cancelados.</p>}
        hint="Leads e agendamentos criados no período."
        results={report.results}
      />
    </div>
    <h2 className="pt-2 font-display text-lg font-semibold">Atendimento e conversão</h2>
    <ContactContextSummary summary={report.contexts} />

    <LeadReconciliationCard data={report.leadReconciliation} />
    <div className="grid gap-4 lg:grid-cols-2">
      <ChartPanel
        variant="attendance"
        title="Atendimento: IA x humano"
        hint="Conversas que o contato iniciou: resolvidas só pela IA contra as que tiveram uma pessoa. Abordagens da equipe, campanhas e lembretes ficam fora."
        attendance={report.attendance}
      />
      <ChartPanel
        variant="closed"
        title="Agendamentos: IA x humano"
        hint="Agendamentos fechados pela IA contra os marcados manualmente."
        closed={report.closed}
      />
    </div>

    <h2 className="font-display text-lg font-semibold">Agentes e leads</h2>
    <div className="grid gap-4 xl:grid-cols-3">
      <ChartPanel
        variant="donut"
        title="Distribuição por agente"
        hint="Conversas ativas por agente."
        slices={report.byAgent}
      />
      <Card className="xl:col-span-2">
        <CardTitle hint="Status dos leads novos no período.">Leads por status</CardTitle>
        <StatusBreakdown data={report.byStatus} />
      </Card>
    </div>

    <div className="grid gap-4 xl:grid-cols-3">
      <ChartPanel
        variant="funnel"
        title="Volumes no período"
        hint="Contatos ativos, contatos com duas mensagens, status atual dos leads novos e agendamentos criados. São bases distintas, não etapas de conversão."
        funnel={report.funnel}
      />
      <ChartPanel
        variant="autonomyRate"
        title="Resolução autônoma"
        hint="Das conversas que o contato iniciou e foram respondidas, quantas só o agente resolveu, sem resposta humana nem transferência registrada."
        autonomyRate={report.autonomyRate}
      />
      <ChartPanel
        variant="followUpRecovery"
        title="Recuperação por follow-up"
        hint="Follow-ups automáticos enviados no período e quantos trouxeram o lead de volta."
        followUpRecovery={report.followUpRecovery}
      />
    </div>

    <h2 className="font-display text-lg font-semibold">Horários e tempo de resposta</h2>
    <div className="grid gap-4 lg:grid-cols-2">
      <ChartPanel
        variant="peakHours"
        title="Horários de pico"
        hint="Quando os leads mandam mensagem — dia da semana × hora, fuso de Brasília."
        peakHours={report.peakHours}
      />
      <ChartPanel
        variant="firstResponseTime"
        title="Tempo até a primeira resposta"
        hint="Quanto tempo passa entre a mensagem do lead e a primeira resposta."
        firstResponseTime={report.firstResponseTime}
      />
    </div>

    <h2 className="font-display text-lg font-semibold">Agenda</h2>
    <ChartPanel
      variant="attendanceOutcome"
      title="Comparecimentos e faltas"
      hint="Consultas que já aconteceram no período, pelo comparecimento marcado."
      attendanceOutcome={report.attendanceOutcome}
    />
  </div>;
}

/** Recuperação de faltas. Some quando não houve falta no período. */
export async function RecoveryView({ tenantId, range, units }: OperationalProps) {
  const recovery = await noShowReport(tenantId, range, units);
  if (!recovery) return null;
  return (
    <Card>
      <CardTitle hint="Faltas no período e resultados registrados até agora. Uma resposta conta em até sete dias do envio. Inclui remarcações vinculadas pela recepção ou pelo agente.">
        Recuperação de faltas
      </CardTitle>
      <div className="grid gap-6 md:grid-cols-2">
        <div>
          <p className="font-display text-3xl font-bold">{Math.round(100 * recovery.attended / recovery.missed)}%</p>
          <p className="mb-4 text-sm">{recovery.attended} de {recovery.missed} faltas terminaram em comparecimento após remarcação.</p>
          <dl className="space-y-2 text-sm">
            {Object.entries({ "Faltas": recovery.missed, "Mensagens enviadas": recovery.sent, "Respostas": recovery.replied,
              "Remarcações": recovery.booked, "Comparecimentos": recovery.attended }).map(([label, value]) =>
              <div key={label} className="flex justify-between gap-2"><dt>{label}</dt><dd className="font-mono">{value}</dd></div>)}
          </dl>
        </div>
        <div>
          <h3 className="mb-3 font-semibold">Motivos das faltas</h3>
          <HorizontalBars points={recovery.reasons} empty="Sem motivos registrados." />
        </div>
      </div>
    </Card>
  );
}
