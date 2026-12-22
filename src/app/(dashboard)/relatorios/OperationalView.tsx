import { Card, CardTitle } from "@/components/ui/card";
import { FadeIn } from "@/components/ui/FadeIn";
import { Stat } from "@/components/ui/stat";
import type { PeriodReport } from "@/modules/reports/service";
import { ChartPanel } from "./ChartPanel";
import { ContactContextSummary } from "./ContactContextSummary";
import { LeadReconciliationCard } from "./LeadReconciliationCard";
import { StatusBreakdown } from "./StatusBreakdown";

function OperationalKpis({ kpis }: { kpis: PeriodReport["kpis"] }) {
  const prev = kpis.prev;
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 2xl:grid-cols-5">
      <Stat
        label="Contatos que escreveram"
        about="Contatos com ao menos uma mensagem recebida no período, mesmo que a conversa tenha começado antes."
        value={String(kpis.conversations)}
        delta={prev ? kpis.conversations - prev.conversations : undefined}
      />
      <Stat
        label="Contatos atendidos"
        value={String(kpis.attendedContacts)}
        delta={prev ? kpis.attendedContacts - prev.attendedContacts : undefined}
        about="Contatos que escreveram e receberam resposta do agente ou da equipe no período. Mesma regra do relatório mensal, respeitando os agentes selecionados nele."
      />
      <Stat
        label="Leads novos"
        about="Registros de contato criados no período, inclusive os criados por uma abordagem da clínica. Não representa aquisição por tráfego."
        value={String(kpis.leads)}
        delta={prev ? kpis.leads - prev.leads : undefined}
      />
      <Stat
        label="Agendamentos criados"
        about="Agendamentos não cancelados criados no período, de todos os tipos e origens. O mensal destaca avaliações criadas pelo agente."
        value={String(kpis.scheduled)}
        delta={prev ? kpis.scheduled - prev.scheduled : undefined}
      />
      <Stat
        label="Avaliações agendadas pelo agente"
        value={String(kpis.evaluations)}
        delta={prev ? kpis.evaluations - prev.evaluations : undefined}
        about="Avaliações não canceladas criadas pelo agente no período. No mês completo, usa as mesmas regras de tipo e seleção de agentes da revisão mensal."
      />
      <Stat
        label="Mensagens recebidas"
        value={String(kpis.inbound)}
        delta={prev ? kpis.inbound - prev.inbound : undefined}
      />
      <Stat
        label="Mensagens enviadas"
        value={String(kpis.outbound)}
        delta={prev ? kpis.outbound - prev.outbound : undefined}
      />
      <Stat
        label="Taxa de resposta"
        value={`${Math.round(kpis.responseRate * 100)}%`}
        hint={prev ? `antes ${Math.round(prev.responseRate * 100)}%` : undefined}
        about="Dos contatos que escreveram no período, quantos receberam resposta do agente ou da equipe depois da mensagem."
      />
      <Stat label="Leads quentes" value={String(kpis.hotLeads)} hint="agora" />
      <Stat label="Precisam de você" value={String(kpis.needsHuman)} hint="agora" />
    </div>
  );
}

/** Visão operacional: indicadores do período e gráficos. */
export function OperationalView({ report }: { report: PeriodReport }) {
  return (
    <>
      <FadeIn>
        <OperationalKpis kpis={report.kpis} />
      </FadeIn>

      <FadeIn>
        <ContactContextSummary summary={report.contexts} />
      </FadeIn>

      <FadeIn>
        <LeadReconciliationCard data={report.leadReconciliation} />
      </FadeIn>

      <FadeIn>
        <div className="grid gap-6 lg:grid-cols-2">
          <ChartPanel
            variant="flow"
            title="Fluxo de mensagens"
            hint="Mensagens recebidas e enviadas ao longo do período."
            flow={report.flow}
          />
          <ChartPanel
            variant="results"
            title="Resultados"
            hint="O que as conversas geraram, período a período."
            results={report.results}
          />
        </div>
      </FadeIn>

      <FadeIn>
        <div className="grid gap-6 lg:grid-cols-2">
          <ChartPanel
            variant="attendance"
            title="Atendimento: IA x humano"
            hint="Conversas que o paciente iniciou: resolvidas só pela IA contra as que tiveram uma pessoa. Abordagens da equipe, campanhas e lembretes ficam fora."
            attendance={report.attendance}
          />
          <ChartPanel
            variant="closed"
            title="Agendamentos: IA x humano"
            hint="Agendamentos fechados pela IA contra os marcados manualmente."
            closed={report.closed}
          />
        </div>
      </FadeIn>

      <FadeIn>
        <div className="grid gap-6 lg:grid-cols-3">
          <ChartPanel
            variant="donut"
            title="Distribuição por agente"
            hint="Conversas ativas por agente."
            slices={report.byAgent}
          />
          <Card className="lg:col-span-2">
            <CardTitle hint="Status dos leads novos no período.">Leads por status</CardTitle>
            <StatusBreakdown data={report.byStatus} />
          </Card>
        </div>
      </FadeIn>

      <FadeIn>
        <div className="grid gap-6 lg:grid-cols-3">
          <ChartPanel
            variant="funnel"
            title="Volumes no período"
            hint="Contatos ativos, contatos com duas mensagens, status atual dos leads novos e agendamentos criados. São bases distintas, não etapas de conversão."
            funnel={report.funnel}
          />
          <ChartPanel
            variant="autonomyRate"
            title="Resolução autônoma"
            hint="Das conversas que o paciente iniciou e foram respondidas, quantas só o agente resolveu, sem resposta humana nem transferência registrada."
            autonomyRate={report.autonomyRate}
          />
          <ChartPanel
            variant="followUpRecovery"
            title="Recuperação por follow-up"
            hint="Follow-ups automáticos enviados no período e quantos trouxeram o lead de volta."
            followUpRecovery={report.followUpRecovery}
          />
        </div>
      </FadeIn>

      <FadeIn>
        <div className="grid gap-6 lg:grid-cols-2">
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
      </FadeIn>

      <FadeIn>
        <ChartPanel
          variant="attendanceOutcome"
          title="Comparecimento e no-show"
          hint="Consultas que já aconteceram no período, pelo comparecimento marcado."
          attendanceOutcome={report.attendanceOutcome}
        />
      </FadeIn>
    </>
  );
}
