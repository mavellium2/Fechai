import type { Metadata } from "next";
import { BarChart3, Download } from "lucide-react";
import { requirePagePermission, requireTenant, requireOwner } from "@/lib/session";
import { redirect } from "next/navigation";
import { requireProductAccess } from "@/lib/require-product";
import { publishedMonthlyMonths, selectPublishedMonth } from "@/modules/reports/monthly-publication";
import { computeMonthlyReport } from "@/modules/reports/monthly";
import { MonthlyView } from "./MonthlyView";
import { MonthlyReportDocument } from "./monthly-v2/MonthlyReportDocument";
import { MonthlyReportEvidence } from "./monthly-v2/MonthlyReportEvidence";
import { MonthPicker } from "@/components/ui/month-picker";
import { prisma } from "@/lib/prisma";
import { engagedLead } from "@/modules/contacts/imported";
import {
  computeFinancialSummary,
  computePeriodReport,
  resolveRange,
  type ReportRange,
  type PeriodKey,
} from "@/modules/reports/service";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Suspense } from "react";
import { ReportSkeleton } from "./ReportSkeleton";
import { OperationalSummary, MessageTotals } from "./OperationalSummary";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { resolveUnitScope, type UnitScope } from "@/modules/units/units";

/** Chave do filtro de unidade que volta a mostrar todas as da pessoa. */
const ALL_UNITS = "todas";
import { PageHeader } from "@/components/ui/page-header";

import { getAffiliateByUser, approveMaturedCommissions } from "@/modules/affiliates/service";
import { getAccountRoles, isAffiliateOnly } from "@/modules/affiliates/roles";
import { getAffiliateOverview } from "@/modules/affiliates/stats";
import { AfiliadoView } from "./AfiliadoView";
import { ChartPanel } from "./ChartPanel";
import { FinancialView } from "./FinancialView";
import { noShowReport } from "@/modules/reports/no-shows";
import { HorizontalBars } from "@/components/charts/HorizontalBars";
import { TriagePanel } from "./TriagePanel";
import { LeadQualityView } from "./LeadQualityView";
import { loadLeadQuality } from "@/modules/lead-insights/queries";
import { periodAssumptions } from "@/modules/reports/monthly-assumptions";
import { RangePicker } from "./RangePicker";
import { StatusBreakdown } from "./StatusBreakdown";
import { ContactContextSummary } from "./ContactContextSummary";
import { LeadReconciliationCard } from "./LeadReconciliationCard";
import { SatisfactionView } from "./SatisfactionView";
import { loadSatisfaction } from "@/modules/satisfaction/queries";
import { getSurveySettings } from "@/modules/satisfaction/settings-store";
import { CampaignView } from "./CampaignView";
import { BroadcastReportView } from "./BroadcastReportView";
import { loadBroadcastCampaignReport } from "@/modules/reports/broadcast-campaigns";
import { loadCampaignReport } from "@/modules/campaign-reports/queries";
import { getCampaignSettings } from "@/modules/campaign-reports/settings-store";
import { parseGapSettings } from "@/modules/knowledge-gaps/settings";

export const metadata: Metadata = { title: "Relatórios" };

const PERIODS: PeriodKey[] = ["hoje", "7", "30", "mes", "ano", "tudo"];
// A aba "Afiliados" só existe para quem está no programa — o filtro abaixo
// remove a opção de quem não é afiliado, e a página cai na visão padrão se
// alguém digitar ?visao=afiliados na URL sem ter cadastro.
const VIEWS = ["operacional", "financeiro", "leads", "campanhas", "satisfacao", "mensal", "afiliados"] as const;
type View = (typeof VIEWS)[number];

export default async function RelatoriosPage({
  searchParams,
}: {
  searchParams: Promise<{ periodo?: string; de?: string; ate?: string; visao?: string; mes?: string; nota?: string; agente?: string; secao?: string; ordem?: string; disparo?: string; unidade?: string }>;
}) {
  const { tenantId, member } = await requireTenant();
  const session = await requireOwner();
  const { periodo, de, ate, visao, mes, nota, agente, secao, ordem, disparo, unidade } = await searchParams;
  const period = (PERIODS as string[]).includes(periodo ?? "") ? (periodo as PeriodKey) : "30";

  // O afiliado é do USUÁRIO, não do tenant: a mesma pessoa pode ser cliente e
  // afiliada, e é o login dela que define quais abas existem.
  const [affiliate, roles] = await Promise.all([
    getAffiliateByUser(session.user.id),
    getAccountRoles(session.user.id),
  ]);
  const affiliateOnly = isAffiliateOnly(roles);
  // SEG-07: unidade escolhida (ou as da pessoa). Quem atua só em algumas
  // unidades vê só a visão operacional delas: as outras visões são da conta.
  const [units, publishedMonths] = affiliateOnly ? [null, []] : await Promise.all([
    resolveUnitScope(tenantId, member, unidade),
    publishedMonthlyMonths(tenantId),
  ]);
  const unitParam = units?.selected ?? null;

  // Quem só afilia tem uma aba só — as outras medem o agente, que essa conta
  // não usa. É também o padrão ao abrir /relatorios sem `?visao=`.
  const requested = (VIEWS as readonly string[]).includes(visao ?? "")
    ? (visao as View)
    : affiliateOnly
      ? "afiliados"
      : "operacional";
  const month = selectPublishedMonth(publishedMonths, mes);
  const view: View = affiliateOnly
    ? "afiliados"
    : (requested === "afiliados" && !affiliate) || (requested === "mensal" && !month)
        || (units?.restricted && requested !== "afiliados")
      ? "operacional"
      : requested;

  const range = resolveRange(period, de, ate);
  // Os relatórios da clínica pedem a permissão do papel na equipe (SEG-05). A
  // aba de afiliados é da própria pessoa e não depende do papel.
  if (view !== "afiliados") await requirePagePermission("relatorios:ver");
  if (view === "mensal") await requireProductAccess();
  const monthlyReport = view === "mensal" && month ? await computeMonthlyReport(tenantId, month) : null;
  // Uma revisão reaberta durante esta leitura não pode aparecer ao cliente.
  if (view === "mensal" && monthlyReport?.status !== "ready") redirect("/relatorios");

  if (view === "afiliados" && affiliate) {
    // Amadurece as comissões antes de somar, para o card bater com o painel.
    await approveMaturedCommissions(affiliate.id);
  }

  const ratingFilter = /^[1-5]$/.test(nota ?? "") ? Number(nota) : null;
  const agentFilter = agente && agente.length <= 40 ? agente : null;
  // Para quem não é da clínica (Mavellium personificando), o comentário chega mascarado.
  const [satisfaction, surveySettings] =
    view === "satisfacao"
      ? await Promise.all([
          loadSatisfaction(
            tenantId,
            { from: range.from, to: new Date(range.to.getTime() + 1), rating: ratingFilter, agentId: agentFilter },
            { maskComments: session.user.impersonating === true },
          ),
          getSurveySettings(tenantId),
        ])
      : [null, null];

  const campaignTenant = view === "campanhas" ? await prisma.tenant.findUnique({
    where: { id: tenantId }, select: { status: true, metaWhatsappEnabled: true },
  }) : null;
  const showBroadcasts = campaignTenant?.status === "active" && campaignTenant.metaWhatsappEnabled;
  const campaignSection = showBroadcasts && secao !== "anuncios" ? "disparos" : "anuncios";
  const broadcastReport = view === "campanhas" && campaignSection === "disparos"
    ? await loadBroadcastCampaignReport(tenantId, range) : null;

  const [campaigns, campaignSettings, campaignGroup] =
    view === "campanhas" && campaignSection === "anuncios"
      ? await Promise.all([
          // "Tudo" não tem início: a conta toda, desde sempre.
          loadCampaignReport(tenantId, { from: range.from ?? new Date(0), to: new Date(range.to.getTime() + 1) }, { appointmentDetails: true }),
          getCampaignSettings(tenantId),
          prisma.knowledgeGapSettings.findUnique({ where: { tenantId }, select: { groupId: true, groupName: true } }),
        ])
      : [null, null, null];
  const { groupId, groupName } = parseGapSettings(campaignGroup);

  const [hasAnyData, financial, leadQuality, affiliateOverview] = await Promise.all([
    publishedMonths.length || view === "afiliados" || view === "campanhas"
      ? true : prisma.lead.findFirst({ where: { tenantId, isTest: false, AND: [engagedLead] }, select: { id: true } }),
    view === "financeiro" ? computeFinancialSummary(tenantId, range) : null,
    // "Agendou" segue a regra e as premissas do mensal (competência inteira herda a revisão).
    view === "leads" ? periodAssumptions(tenantId, range.from, new Date(range.to.getTime() + 1))
      .then((assumptions) => loadLeadQuality(tenantId, { from: range.from, to: new Date(range.to.getTime() + 1) }, { assumptions })) : null,
    view === "afiliados" && affiliate ? getAffiliateOverview(affiliate.id) : null,
  ]);

  // Conta sem nenhuma conversa: a grade de zeros não informa nada e ainda dá a
  // impressão de que o relatório quebrou. Estado vazio com o próximo passo.
  //
  // A aba de afiliados escapa dessa saída de propósito: os ganhos não dependem
  // de a conta ter conversas — um afiliado que nunca usou o agente ainda
  // precisa ver o que indicou.
  if (!hasAnyData) {
    return (
      <div className="w-full space-y-8">
        <PageHeader
          eyebrow="relatórios"
          title="Relatórios"
          description="Gráficos e indicadores aparecem assim que seu agente tiver a primeira conversa."
        />
        <Card>
          <EmptyState
            icon={BarChart3}
            title="Ainda não há o que medir"
            description="Os indicadores aparecem após a primeira conversa real. Conversas de teste ficam fora dos relatórios."
            action={<ButtonLink href="/conversas">Ver conversas</ButtonLink>}
          />
        </Card>
      </div>
    );
  }


  const viewQuery = (key: string) => {
    const qs = new URLSearchParams();
    if (de) qs.set("de", de);
    if (ate) qs.set("ate", ate);
    if (!de) qs.set("periodo", period);
    qs.set("visao", key);
    if (month) qs.set("mes", month);
    if (unitParam) qs.set("unidade", unitParam);
    return qs;
  };
  const unitHref = (key: string) => {
    const qs = viewQuery("operacional");
    if (key === ALL_UNITS) qs.delete("unidade");
    else qs.set("unidade", key);
    return `/relatorios?${qs}`;
  };
  const viewHref = (key: string) => `/relatorios?${viewQuery(key)}`;

  const campaignHref = (section: string, options: { sort?: string; selected?: string } = {}) => {
    const query = viewQuery("campanhas");
    query.set("secao", section);
    if (options.sort) query.set("ordem", options.sort);
    if (options.selected) query.set("disparo", options.selected);
    return `/relatorios?${query}`;
  };

  // Filtros da lista de satisfação; mantém visão e período.
  const satisfactionHref = ({ nota: n, agente: a }: { nota?: string | null; agente?: string | null }) => {
    const qs = new URLSearchParams();
    if (de) qs.set("de", de);
    if (ate) qs.set("ate", ate);
    if (!de) qs.set("periodo", period);
    qs.set("visao", "satisfacao");
    if (n) qs.set("nota", n);
    if (a) qs.set("agente", a);
    return `/relatorios?${qs.toString()}`;
  };

  const exportQs = new URLSearchParams();
  if (de) exportQs.set("de", de);
  if (ate) exportQs.set("ate", ate);
  if (!de) exportQs.set("periodo", period);
  if (unitParam) exportQs.set("unidade", unitParam);

  return (
    <div className="w-full min-w-0 space-y-5">
      <PageHeader
        eyebrow="relatórios"
        title="Relatórios"
        className="[&>div>div:nth-child(2)]:ml-auto"
        actions={<>
          {view === "operacional" && (
            <ButtonLink prefetch={false} href={`/relatorios/export?${exportQs.toString()}`} variant="outline" size="sm">
              <Download size={14} aria-hidden />
              Exportar CSV
            </ButtonLink>
          )}
          {view === "mensal" && monthlyReport && <ButtonLink prefetch={false} href={`/relatorios/mensal/pdf?mes=${month}`} variant="outline" size="sm"><Download size={14} aria-hidden />Exportar PDF</ButtonLink>}
          {view !== "afiliados" && view !== "mensal" && (
            <RangePicker active={de ? "custom" : period} de={de} ate={ate} visao={view}
              secao={view === "campanhas" ? campaignSection : undefined} unidade={unitParam ?? undefined} />
          )}
        </>}
        description={
          view === "afiliados"
            ? "Seus ganhos como afiliado, mês a mês."
            : view === "mensal"
              ? "Resultados do mês em atendimento, avaliações agendadas e comparecimento. Revisado pela Mavellium."
            : view === "financeiro"
              ? `Retorno estimado do investimento no projeto — ${range.label}.`
            : view === "leads"
              ? `De onde vêm os leads, o que perguntam e por que não fecham — ${range.label}.`
            : view === "campanhas"
              ? campaignSection === "disparos"
                ? `Envios, respostas e agendamentos dos disparos confirmados no período — ${range.label}.`
                : `De qual anúncio vieram os leads e o que aconteceu com eles — ${range.label}.`
            : view === "satisfacao"
              ? `O que os contatos acharam do atendimento — ${range.label}.`
              : `Atendimento, leads e agendamentos · ${range.label}.`
        }
      />
      {!affiliateOnly && (
        <FilterTabs
          accent="signal"
          className="gap-1 border-b border-ink/10 pb-3 panel:border-white/10 [&>a]:rounded-control [&>a:not([aria-current])]:text-neutral panel:[&>a:not([aria-current])]:text-white/75"
          label="Visão dos relatórios"
          options={[
            { key: "operacional", label: "Operacional" },
            ...(units?.restricted ? [] : [
              { key: "financeiro", label: "Financeiro" },
              { key: "leads", label: "Qualidade dos leads" },
              { key: "campanhas", label: "Campanhas" },
              { key: "satisfacao", label: "Satisfação" },
              ...(publishedMonths.length ? [{ key: "mensal", label: "Relatório mensal" }] : []),
            ]),
            ...(affiliate ? [{ key: "afiliados", label: "Afiliados" }] : []),
          ]}
          active={view}
          href={viewHref}
        />
      )}
      {view === "operacional" && units && units.units.length > 1 && (
        <FilterTabs accent="signal"
          label="Unidade"
          options={[
            { key: ALL_UNITS, label: units.restricted ? "Minhas unidades" : "Todas as unidades" },
            ...units.units.map((unit) => ({ key: unit.id, label: unit.name })),
          ]}
          active={unitParam ?? ALL_UNITS}
          href={unitHref}
        />
      )}

      {view === "mensal" && month && <MonthPicker value={month} href={viewHref("mensal")} availableMonths={publishedMonths} />}

      {/* Meses fechados antes do relatório v2 não têm `data` e seguem na visão antiga. */}
      {view === "mensal" && monthlyReport ? (monthlyReport.data ? <><MonthlyReportDocument report={monthlyReport} /><MonthlyReportEvidence report={monthlyReport} /></> : <MonthlyView report={monthlyReport} />) : view === "operacional" ? (
        <div key={exportQs.toString()} className="space-y-4">
          <Suspense fallback={<ReportSkeleton />}>
            <OperationalView tenantId={tenantId} range={range} units={units} />
          </Suspense>
          <Suspense fallback={null}>
            <RecoveryView tenantId={tenantId} range={range} units={units} />
          </Suspense>
        </div>
      ) : view === "financeiro" && financial ? (
        <div className="space-y-8">
          <FinancialView summary={financial} />
          {/* Triagem fica na visão Financeira, e não na Operacional, porque a
              pergunta que ela responde é de dinheiro ("o que deixei de
              gastar"), do mesmo tipo do ROI logo acima. */}
          <section className="space-y-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-ink panel:text-white">
                O que o agente filtrou
              </h2>
              <p className="mt-1 max-w-prose text-sm text-neutral panel:text-white/55">
                Contatos que não eram clientes em potencial e o agente
                encerrou sozinho — sem ocupar ninguém da equipe.
              </p>
            </div>
            <TriagePanel triage={financial.triage} />
          </section>
        </div>
      ) : view === "leads" && leadQuality ? (
        <LeadQualityView quality={leadQuality} period={range.label} />
      ) : view === "campanhas" ? (
        <div className="min-w-0 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {showBroadcasts && <FilterTabs label="Seções do relatório de campanhas" active={campaignSection}
              options={[{ key: "disparos", label: "Disparos" }, { key: "anuncios", label: "Anúncios" }]}
              href={(section) => campaignHref(section)} />}
            <ButtonLink href="/campanhas" variant="outline" size="sm">Gerenciar campanhas</ButtonLink>
          </div>
          {broadcastReport ? (
            <BroadcastReportView report={broadcastReport} sort={ordem} selected={disparo}
              hrefFor={(options) => campaignHref("disparos", options)} />
          ) : campaigns && campaignSettings && (
            <CampaignView report={campaigns} settings={campaignSettings}
              questionsGroup={{ id: groupId, name: groupName }} period={range.label} />
          )}
        </div>
      ) : view === "satisfacao" && satisfaction && surveySettings ? (
        <SatisfactionView
          overview={satisfaction}
          settings={surveySettings}
          period={range.label}
          ratingFilter={ratingFilter}
          agentFilter={agentFilter}
          hrefFor={satisfactionHref}
          linkConversations={session.user.impersonating !== true}
        />
      ) : view === "afiliados" && affiliateOverview ? (
        <AfiliadoView overview={affiliateOverview} />
      ) : null}
    </div>
  );
}

type OperationalProps = {
  tenantId: string;
  range: ReportRange;
  units: UnitScope | null;
};

async function OperationalView({ tenantId, range, units }: OperationalProps) {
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

async function RecoveryView({ tenantId, range, units }: OperationalProps) {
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
