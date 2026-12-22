import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BarChart3 } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { MonthPicker } from "@/components/ui/month-picker";
import { PageHeader } from "@/components/ui/page-header";
import { requireProductAccess } from "@/lib/require-product";
import { requireOwner, requirePagePermission, requireTenant } from "@/lib/session";
import { getAccountRoles, isAffiliateOnly } from "@/modules/affiliates/roles";
import { approveMaturedCommissions, getAffiliateByUser } from "@/modules/affiliates/service";
import { computeMonthlyReport } from "@/modules/reports/monthly";
import { publishedMonthlyMonths, selectPublishedMonth } from "@/modules/reports/monthly-publication";
import { resolveRange } from "@/modules/reports/service";
import { resolveUnitScope } from "@/modules/units/units";
import { ReportBody } from "./ReportBody";
import { loadReportData } from "./report-data";
import { parsePeriod, reportLinks, resolveView, viewDescription, type ReportSearch } from "./report-params";
import { ReportActions, ReportToolbar } from "./ReportToolbar";

export const metadata: Metadata = { title: "Relatórios" };

export default async function RelatoriosPage({ searchParams }: { searchParams: Promise<ReportSearch> }) {
  const { tenantId, member } = await requireTenant();
  const session = await requireOwner();
  const search = await searchParams;
  const { de, ate } = search;
  const period = parsePeriod(search.periodo);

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
    resolveUnitScope(tenantId, member, search.unidade),
    publishedMonthlyMonths(tenantId),
  ]);
  const unitParam = units?.selected ?? null;
  const month = selectPublishedMonth(publishedMonths, search.mes);
  const view = resolveView(search.visao, {
    affiliateOnly, isAffiliate: Boolean(affiliate), hasMonth: Boolean(month), restrictedUnits: Boolean(units?.restricted),
  });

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

  const impersonating = session.user.impersonating === true;
  const data = await loadReportData({
    tenantId, view, range, search, hasMonthly: publishedMonths.length > 0, affiliateId: affiliate?.id ?? null, impersonating,
  });

  // Conta sem nenhuma conversa: a grade de zeros não informa nada e ainda dá a
  // impressão de que o relatório quebrou. Estado vazio com o próximo passo.
  //
  // A aba de afiliados escapa dessa saída de propósito: os ganhos não dependem
  // de a conta ter conversas — um afiliado que nunca usou o agente ainda
  // precisa ver o que indicou.
  if (!data.hasAnyData) return <NoDataYet />;

  const links = reportLinks({ period, de, ate, month, unitParam });
  const section = data.campaigns?.section;

  return (
    <div className="w-full min-w-0 space-y-5">
      <PageHeader
        eyebrow="relatórios"
        title="Relatórios"
        className="[&>div>div:nth-child(2)]:ml-auto"
        actions={<ReportActions view={view} period={period} de={de} ate={ate} links={links} unitParam={unitParam}
          monthlyPdf={monthlyReport ? month : null} section={section} />}
        description={viewDescription(view, section ?? "anuncios", range.label)}
      />

      <ReportToolbar
        view={view}
        links={links}
        units={units}
        affiliateOnly={affiliateOnly}
        isAffiliate={Boolean(affiliate)}
        hasMonthly={publishedMonths.length > 0}
      />

      {view === "mensal" && month && <MonthPicker value={month} href={links.viewHref("mensal")} availableMonths={publishedMonths} />}

      <ReportBody view={view} tenantId={tenantId} units={units} range={range} monthly={monthlyReport} data={data} links={links} search={search} impersonating={impersonating} />
    </div>
  );
}

function NoDataYet() {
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
