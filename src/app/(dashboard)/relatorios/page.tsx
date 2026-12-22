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
import { ReportToolbar } from "./ReportToolbar";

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
  const units = affiliateOnly ? null : await resolveUnitScope(tenantId, member, search.unidade);
  const unitParam = units?.selected ?? null;

  const publishedMonths = affiliateOnly ? [] : await publishedMonthlyMonths(tenantId);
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
    tenantId, view, range, search, units, affiliateId: affiliate?.id ?? null, affiliateOnly, impersonating,
  });

  // Conta sem nenhuma conversa: a grade de zeros não informa nada e ainda dá a
  // impressão de que o relatório quebrou. Estado vazio com o próximo passo.
  //
  // A aba de afiliados escapa dessa saída de propósito: os ganhos não dependem
  // de a conta ter conversas — um afiliado que nunca usou o agente ainda
  // precisa ver o que indicou.
  const worksWithoutLeads = view === "afiliados" || view === "mensal" || view === "campanhas";
  if (data.leadCount === 0 && publishedMonths.length === 0 && !worksWithoutLeads) return <NoDataYet />;

  const links = reportLinks({ period, de, ate, month, unitParam });
  const section = data.campaigns?.section;

  return (
    <div className="w-full space-y-6">
      <PageHeader
        eyebrow="relatórios"
        title="Números da sua conta"
        description={viewDescription(view, section ?? "anuncios", range.label)}
      />

      <ReportToolbar
        view={view}
        period={period}
        de={de}
        ate={ate}
        links={links}
        units={units}
        affiliateOnly={affiliateOnly}
        isAffiliate={Boolean(affiliate)}
        hasMonthly={publishedMonths.length > 0}
        monthlyPdf={monthlyReport ? month : null}
        section={section}
      />

      {view === "mensal" && month && <MonthPicker value={month} href={links.viewHref("mensal")} availableMonths={publishedMonths} />}

      <ReportBody monthly={monthlyReport} data={data} links={links} period={range.label} search={search} impersonating={impersonating} />
    </div>
  );
}

function NoDataYet() {
  return (
    <div className="w-full space-y-8">
      <PageHeader
        eyebrow="relatórios"
        title="Números da sua conta"
        description="Gráficos e indicadores aparecem assim que seu agente tiver a primeira conversa."
      />
      <Card>
        <EmptyState
          icon={BarChart3}
          title="Ainda não há o que medir"
          description="Conecte o WhatsApp ou faça um teste no sandbox para começar — os números passam a aparecer aqui a cada carregamento."
          action={<ButtonLink href="/conversas">Testar no sandbox</ButtonLink>}
        />
      </Card>
    </div>
  );
}
