"use client";

import type { ReactNode } from "react";
import { Card, CardTitle } from "@/components/ui/card";
import { ChartActions } from "@/components/charts/ChartActions";
import { ChartTable } from "@/components/charts/ChartTable";
import { FunnelChart } from "@/components/charts/FunnelChart";
import { HeatmapChart } from "@/components/charts/HeatmapChart";
import { HorizontalBars } from "@/components/charts/HorizontalBars";
import { MeterChart } from "@/components/charts/MeterChart";
import type {
  AiHumanPoint,
  AttendanceOutcomePoint,
  AttendancePoint,
  FlowPoint,
  FunnelStep,
  HeatmapCell,
  ResponseTimeBucket,
  ResultPoint,
} from "@/modules/reports/service";
import { BarsChart } from "./BarsChart";
import { DonutChart } from "./DonutChart";
import { SeriesChart } from "./SeriesChart";

type ChartData =
  | { variant: "flow"; flow: FlowPoint[] }
  | { variant: "results"; results: ResultPoint[] }
  | { variant: "donut"; slices: { name: string; count: number }[] }
  | { variant: "attendance"; attendance: AttendancePoint[] }
  | { variant: "closed"; closed: AiHumanPoint[] }
  | { variant: "funnel"; funnel: FunnelStep[] }
  | { variant: "peakHours"; peakHours: HeatmapCell[] }
  | { variant: "firstResponseTime"; firstResponseTime: ResponseTimeBucket[] }
  | { variant: "autonomyRate"; autonomyRate: { current: number; previous: number | null } }
  | { variant: "followUpRecovery"; followUpRecovery: { sent: number; recovered: number } }
  | { variant: "attendanceOutcome"; attendanceOutcome: AttendanceOutcomePoint[] };

const DESCRIPTIONS: Record<ChartData["variant"], string> = {
  flow: "Mensagens gravadas em conversas reais (o sandbox de teste não conta). Recebidas são mensagens do cliente (role user); enviadas são respostas do agente e mensagens manuais do painel (role assistant). Contadas pela data em que foram gravadas.",
  results: "Leads novos são contatos criados no período, sem o sandbox. Agendamentos usam a data de criação e excluem os cancelados.",
  donut: "Conversas com atividade no período, agrupadas pelo agente que as atendeu. Conversas sem agente vinculado aparecem como 'Sem agente'.",
  attendance: "Só conversas que o contato iniciou (novo contato ou contato da base que voltou a escrever), na data da chegada. Só IA: só o agente respondeu, sem pessoa nem transferência registrada. Com humano: o agente e a equipe (IA + humano) ou só a equipe (só humano). Abordagens da equipe, campanhas, lembretes e retomadas não entram: a conversa nasceu de nós. Envio automático (lembrete, disparo) não conta como resposta da equipe. O sandbox de teste não conta.",
  closed: "Leads que fecharam um horário efetivado (status 'Agendado' ou 'Concluído'), divididos por quem marcou: a IA, pela ferramenta de agendamento durante a conversa, ou o dono, manualmente no painel. Agendamentos cancelados não contam — antes contavam, o que divergia do KPI 'Agendamentos' ao lado. O sandbox de teste não conta.",
  funnel: "Conversas, leads engajados (2+ mensagens do lead), leads quentes e agendados, todos entre quem CHEGOU no período — o status é o de agora, não há histórico de quando cada lead mudou de etapa. O sandbox de teste não conta.",
  peakHours: "Mensagens do lead (role user) no período, agrupadas por dia da semana e hora, no fuso de Brasília. Mais escuro é mais mensagens. O sandbox de teste não conta.",
  firstResponseTime: "Tempo entre a mensagem do lead e a primeira resposta seguinte na mesma conversa (IA ou humano), agrupado em faixas. Conversas sem resposta no período não entram. O sandbox de teste não conta.",
  autonomyRate: "Das conversas que o contato iniciou e foram respondidas no período, a fração que só a IA resolveu, sem uma pessoa responder nem transferência registrada. A base soma só IA, IA + humano e só humano — a mesma do gráfico 'Atendimento: IA x humano'. Abordagens da equipe, campanhas, lembretes e retomadas ficam fora; o período anterior usa a mesma regra.",
  followUpRecovery: "Conversas com um follow-up automático enviado no período e, destas, quantas tiveram uma resposta do lead depois do envio, dentro do mesmo período.",
  attendanceOutcome: "Consultas de pé cujo horário caiu no período, pelo comparecimento marcado na agenda (ou mapeado do Clinicorp): compareceu ou faltou. Agendar ou confirmar não conta como comparecimento — consulta que ninguém conferiu aparece como não verificada na tabela, e cancelada não entra.",
};

type ChartContent = {
  chart: (tall: boolean) => ReactNode;
  table: { head: string[]; rows: string[][]; foot: string[] };
  sources: [string, string][];
};

const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const SANDBOX_EXCLUSION: [string, string] = ["Testes (sandbox)", "excluídos"];

function total<T>(points: T[], value: (point: T) => number) {
  return String(points.reduce((sum, point) => sum + value(point), 0));
}

function coveredPeriod(points: { label: string }[]): [string, string] {
  return ["Período coberto", `${points[0]?.label ?? "—"} a ${points[points.length - 1]?.label ?? "—"}`];
}

function chartContent(data: ChartData): ChartContent {
  switch (data.variant) {
    case "flow": {
      const points = data.flow;
      const inbound = total(points, (p) => p.inbound);
      const outbound = total(points, (p) => p.outbound);
      const series = points.map((p) => ({ key: p.key, label: p.label, a: p.inbound, b: p.outbound }));
      return {
        chart: (tall) => (
          <SeriesChart points={series} labelA="Recebidas" labelB="Enviadas" colorA="text-success" colorB="text-neutral"
            empty="Nenhuma mensagem no período." className={tall ? "h-64" : undefined} />
        ),
        table: {
          head: ["Período", "Recebidas", "Enviadas"],
          rows: points.map((p) => [p.label, String(p.inbound), String(p.outbound)]),
          foot: ["Total", inbound, outbound],
        },
        sources: [
          ["Mensagens recebidas do cliente", inbound],
          ["Mensagens enviadas (agente + painel)", outbound],
          coveredPeriod(points),
          SANDBOX_EXCLUSION,
        ],
      };
    }
    case "results": {
      const points = data.results;
      const leads = total(points, (p) => p.leads);
      const appointments = total(points, (p) => p.appts);
      return {
        chart: (tall) => <BarsChart points={points} className={tall ? "h-64" : undefined} />,
        table: {
          head: ["Período", "Leads novos", "Agendamentos"],
          rows: points.map((p) => [p.label, String(p.leads), String(p.appts)]),
          foot: ["Total", leads, appointments],
        },
        sources: [
          ["Leads novos", leads],
          ["Agendamentos", appointments],
          coveredPeriod(points),
          SANDBOX_EXCLUSION,
        ],
      };
    }
    case "donut": {
      const parts = data.slices;
      const count = parts.reduce((sum, part) => sum + part.count, 0);
      return {
        chart: (tall) => <DonutChart slices={parts} className={tall ? "h-48 w-48" : undefined} />,
        table: {
          head: ["Agente", "Conversas", "Participação"],
          rows: parts.map((p) => [p.name, String(p.count), `${Math.round((p.count / count) * 100)}%`]),
          foot: ["Total", String(count), "100%"],
        },
        sources: [
          ["Total de conversas", String(count)],
          ["Agentes distintos", String(parts.length)],
          SANDBOX_EXCLUSION,
        ],
      };
    }
    case "attendance": {
      const points = data.attendance;
      const ai = total(points, (p) => p.ai);
      const aiAndHuman = total(points, (p) => p.aiAndHuman);
      const humanOnly = total(points, (p) => p.humanOnly);
      const series = points.map((p) => ({ key: p.key, label: p.label, a: p.ai, b: p.human }));
      return {
        chart: (tall) => (
          <SeriesChart points={series} labelA="Só IA" labelB="Com humano" colorA="text-success" colorB="text-warn"
            empty="Nenhuma conversa com resposta no período." className={tall ? "h-64" : undefined} />
        ),
        table: {
          head: ["Período", "Só IA", "IA + humano", "Só humano"],
          rows: points.map((p) => [p.label, String(p.ai), String(p.aiAndHuman), String(p.humanOnly)]),
          foot: ["Total", ai, aiAndHuman, humanOnly],
        },
        sources: [
          ["Iniciadas pelo contato, só IA", ai],
          ["Iniciadas pelo contato, IA + humano", aiAndHuman],
          ["Iniciadas pelo contato, só humano", humanOnly],
          ["Abordagens, campanhas e lembretes", "fora da base"],
          coveredPeriod(points),
          SANDBOX_EXCLUSION,
        ],
      };
    }
    case "closed": {
      const points = data.closed;
      const ai = total(points, (p) => p.ai);
      const human = total(points, (p) => p.human);
      const series = points.map((p) => ({ key: p.key, label: p.label, a: p.ai, b: p.human }));
      return {
        chart: (tall) => (
          <SeriesChart points={series} labelA="IA" labelB="Humano" colorA="text-iris" colorB="text-success"
            empty="Nenhum agendamento no período." className={tall ? "h-64" : undefined} />
        ),
        table: {
          head: ["Período", "IA", "Humano"],
          rows: points.map((p) => [p.label, String(p.ai), String(p.human)]),
          foot: ["Total", ai, human],
        },
        sources: [
          ["Agendamentos fechados pela IA", ai],
          ["Agendamentos fechados manualmente", human],
          coveredPeriod(points),
          ["Cancelados", "excluídos"],
          SANDBOX_EXCLUSION,
        ],
      };
    }
    case "funnel": {
      const steps = data.funnel;
      const first = steps[0]?.count ?? 0;
      return {
        chart: () => <FunnelChart steps={steps} />,
        table: {
          head: ["Degrau", "Contagem", "Do primeiro degrau"],
          rows: steps.map((s) => [s.name, String(s.count), first > 0 ? `${Math.round((s.count / first) * 100)}%` : "—"]),
          foot: ["—", "—", "—"],
        },
        sources: steps.map((s) => [s.name, String(s.count)]),
      };
    }
    case "peakHours": {
      const cells = data.peakHours;
      const ranked = cells.filter((c) => c.count > 0).sort((a, b) => b.count - a.count);
      const peak = cells.reduce((best, c) => (c.count > best.count ? c : best), cells[0]);
      return {
        chart: () => <HeatmapChart cells={cells} />,
        table: {
          head: ["Dia", "Hora", "Mensagens"],
          rows: ranked.map((c) => [WEEKDAYS[c.weekday], `${c.hour}h`, String(c.count)]),
          foot: ["Total", "—", total(ranked, (c) => c.count)],
        },
        sources: [
          ["Mensagens do lead no período", total(cells, (c) => c.count)],
          ["Pico", peak ? `${WEEKDAYS[peak.weekday]} às ${peak.hour}h (${peak.count})` : "—"],
          ["Fuso", "Brasília (America/Sao_Paulo)"],
          SANDBOX_EXCLUSION,
        ],
      };
    }
    case "firstResponseTime": {
      const points = data.firstResponseTime;
      const ai = total(points, (p) => p.ai);
      const human = total(points, (p) => p.human);
      const bars = points.map((p) => ({
        key: p.label,
        label: p.label,
        value: p.ai + p.human,
        secondaryLabel: p.human > 0 ? `${p.ai} IA · ${p.human} humano` : undefined,
      }));
      return {
        chart: () => <HorizontalBars points={bars} empty="Nenhuma resposta registrada no período." />,
        table: {
          head: ["Faixa", "IA", "Humano"],
          rows: points.map((p) => [p.label, String(p.ai), String(p.human)]),
          foot: ["Total", ai, human],
        },
        sources: [["Respostas da IA", ai], ["Respostas humanas", human], SANDBOX_EXCLUSION],
      };
    }
    case "autonomyRate": {
      const rate = data.autonomyRate;
      const delta = rate.previous !== null ? rate.current - rate.previous : null;
      const current = `${Math.round(rate.current * 100)}%`;
      const previous = rate.previous === null ? "—" : `${Math.round(rate.previous * 100)}%`;
      return {
        chart: () => (
          <MeterChart value={rate.current} label="Resolvido sem humano" delta={delta}
            hint="Das conversas que o contato iniciou no período." />
        ),
        table: {
          head: ["Período", "Resolução autônoma"],
          rows: [["Atual", current], ["Anterior", previous]],
          foot: ["—", "—"],
        },
        sources: [["Resolução autônoma atual", current], ["Período anterior", previous]],
      };
    }
    case "followUpRecovery": {
      const { sent, recovered } = data.followUpRecovery;
      const rate = sent > 0 ? `${Math.round((recovered / sent) * 100)}%` : "—";
      return {
        chart: () => sent === 0 ? (
          <p className="py-8 text-center text-sm text-neutral panel:text-white/55">Nenhum follow-up enviado no período.</p>
        ) : (
          <HorizontalBars
            points={[
              { key: "sent", label: "Follow-ups enviados", value: sent },
              { key: "recovered", label: "Com resposta depois", value: recovered, secondaryLabel: rate },
            ]}
            empty="Nenhum follow-up enviado no período."
            colorClass="bg-success"
          />
        ),
        table: {
          head: ["Indicador", "Valor"],
          rows: [
            ["Follow-ups enviados", String(sent)],
            ["Com resposta depois", String(recovered)],
            ["Taxa de recuperação", rate],
          ],
          foot: ["—", "—"],
        },
        sources: [
          ["Follow-ups enviados", String(sent)],
          ["Com resposta depois do envio", String(recovered)],
        ],
      };
    }
    case "attendanceOutcome": {
      const points = data.attendanceOutcome;
      const attended = total(points, (p) => p.attended);
      const noShow = total(points, (p) => p.noShow);
      const unknown = total(points, (p) => p.unknown);
      const series = points.map((p) => ({ key: p.key, label: p.label, a: p.attended, b: p.noShow }));
      return {
        chart: (tall) => (
          <SeriesChart points={series} labelA="Compareceu" labelB="Faltou" colorA="text-success" colorB="text-warn"
            empty="Nenhum comparecimento marcado no período. Marque na agenda quem veio e quem faltou."
            className={tall ? "h-64" : undefined} />
        ),
        table: {
          head: ["Período", "Compareceu", "Faltou", "Não verificado"],
          rows: points.map((p) => [p.label, String(p.attended), String(p.noShow), String(p.unknown)]),
          foot: ["Total", attended, noShow, unknown],
        },
        sources: [
          ["Compareceu", attended],
          ["Faltou", noShow],
          ["Não verificado", unknown],
          coveredPeriod(points),
        ],
      };
    }
  }
}

export function ChartPanel({ title, hint, summary, ...data }: { title: string; hint: string; summary?: ReactNode } & ChartData) {
  const { chart, table, sources } = chartContent(data);

  return (
    <Card className="min-w-0 p-4 sm:p-5">
      {/*
        Sem `hint` no título de propósito: o gráfico já tem o botão ⓘ ao lado,
        e duas fontes de explicação no mesmo canto competem entre si. O resumo
        (`hint`) virou a primeira linha do painel do ⓘ, acima do detalhe.
      */}
      <CardTitle
        action={
          <ChartActions
            label={title}
            title={title}
            hint={hint}
            description={DESCRIPTIONS[data.variant]}
            sources={sources}
            full={
              <>
                {chart(true)}
                <ChartTable head={table.head} rows={table.rows} foot={table.foot} />
              </>
            }
          />
        }
      >
        {title}
      </CardTitle>

      {summary && <div className="mb-3 text-neutral panel:text-white/75">{summary}</div>}
      {chart(false)}
    </Card>
  );
}
