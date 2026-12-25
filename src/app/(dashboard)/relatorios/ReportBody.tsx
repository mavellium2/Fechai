import { Suspense, type ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button";
import { FilterTabs } from "@/components/ui/filter-tabs";
import type { computeMonthlyReport } from "@/modules/reports/monthly";
import type { ReportRange } from "@/modules/reports/service";
import type { UnitScope } from "@/modules/units/units";
import { AfiliadoView } from "./AfiliadoView";
import { BroadcastReportView } from "./BroadcastReportView";
import { CampaignView } from "./CampaignView";
import { FinancialView } from "./FinancialView";
import { LeadQualityView } from "./LeadQualityView";
import { MonthlyReportDocument } from "./monthly-v2/MonthlyReportDocument";
import { MonthlyReportEvidence } from "./monthly-v2/MonthlyReportEvidence";
import { MonthlyView } from "./MonthlyView";
import { NaturalnessView } from "./NaturalnessView";
import { OperationalView, RecoveryView } from "./OperationalView";
import type { CampaignData, ReportData } from "./report-data";
import type { ReportLinks, ReportSearch, View } from "./report-params";
import { ReportSkeleton } from "./ReportSkeleton";
import { SatisfactionView } from "./SatisfactionView";
import { TriagePanel } from "./TriagePanel";

type MonthlyReport = NonNullable<Awaited<ReturnType<typeof computeMonthlyReport>>>;

function CampaignsBody({ data, links, period, search }: { data: CampaignData; links: ReportLinks; period: string; search: ReportSearch }) {
  const { showBroadcasts, section, broadcasts, ads } = data;
  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {showBroadcasts && <FilterTabs label="Seções do relatório de campanhas" active={section}
          options={[{ key: "disparos", label: "Disparos" }, { key: "anuncios", label: "Anúncios" }]}
          href={(key) => links.campaignHref(key)} />}
        <ButtonLink href="/campanhas" variant="outline" size="sm">Gerenciar campanhas</ButtonLink>
      </div>
      {broadcasts ? (
        <BroadcastReportView report={broadcasts} sort={search.ordem} selected={search.disparo}
          hrefFor={(options) => links.campaignHref("disparos", options)} />
      ) : ads && (
        <CampaignView report={ads.report} settings={ads.settings}
          questionsGroup={ads.questionsGroup} period={period} />
      )}
    </div>
  );
}

/** O conteúdo da visão aberta. `data` só traz o que ela precisa. */
export function ReportBody({ view, tenantId, units, range, monthly, data, links, search, impersonating }: {
  view: View;
  tenantId: string;
  units: UnitScope | null;
  range: ReportRange & { label: string };
  monthly: MonthlyReport | null;
  data: ReportData;
  links: ReportLinks;
  search: ReportSearch;
  impersonating: boolean;
}): ReactNode {
  const period = range.label;
  // Meses fechados antes do relatório v2 não têm `data` e seguem na visão antiga.
  if (monthly) {
    return monthly.data
      ? <><MonthlyReportDocument report={monthly} /><MonthlyReportEvidence report={monthly} /></>
      : <MonthlyView report={monthly} />;
  }
  if (view === "operacional") {
    // Cada bloco chega quando fica pronto; a chave refaz a espera ao trocar o recorte.
    return (
      <div key={links.exportHref()} className="space-y-4">
        <Suspense fallback={<ReportSkeleton />}>
          <OperationalView tenantId={tenantId} range={range} units={units} />
        </Suspense>
        <Suspense fallback={null}>
          <NaturalnessView tenantId={tenantId} range={range} units={units} />
        </Suspense>
        <Suspense fallback={null}>
          <RecoveryView tenantId={tenantId} range={range} units={units} />
        </Suspense>
      </div>
    );
  }
  if (data.financial) {
    return (
      <div className="space-y-8">
        <FinancialView summary={data.financial} />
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
          <TriagePanel triage={data.financial.triage} />
        </section>
      </div>
    );
  }
  if (data.leadQuality) return <LeadQualityView quality={data.leadQuality} period={period} />;
  if (data.campaigns) return <CampaignsBody data={data.campaigns} links={links} period={period} search={search} />;
  if (data.satisfaction) {
    const { overview, settings, ratingFilter, agentFilter } = data.satisfaction;
    return (
      <SatisfactionView
        overview={overview}
        settings={settings}
        period={period}
        ratingFilter={ratingFilter}
        agentFilter={agentFilter}
        hrefFor={links.satisfactionHref}
        linkConversations={!impersonating}
      />
    );
  }
  return data.affiliateOverview ? <AfiliadoView overview={data.affiliateOverview} /> : null;
}
