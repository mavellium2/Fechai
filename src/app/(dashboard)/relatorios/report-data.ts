import { prisma } from "@/lib/prisma";
import { getAffiliateOverview } from "@/modules/affiliates/stats";
import { loadCampaignReport } from "@/modules/campaign-reports/queries";
import { getCampaignSettings } from "@/modules/campaign-reports/settings-store";
import { engagedLead } from "@/modules/contacts/imported";
import { parseGapSettings } from "@/modules/knowledge-gaps/settings";
import { loadLeadQuality } from "@/modules/lead-insights/queries";
import { loadBroadcastCampaignReport } from "@/modules/reports/broadcast-campaigns";
import { periodAssumptions } from "@/modules/reports/monthly-assumptions";
import { computeFinancialSummary, type ReportRange } from "@/modules/reports/service";
import { loadSatisfaction } from "@/modules/satisfaction/queries";
import { getSurveySettings } from "@/modules/satisfaction/settings-store";
import type { CampaignSection, ReportSearch, View } from "./report-params";

/** O fim do período é inclusivo na tela e exclusivo nas consultas. */
const endOf = (range: ReportRange) => new Date(range.to.getTime() + 1);

async function loadSatisfactionData(tenantId: string, range: ReportRange, search: ReportSearch, maskComments: boolean) {
  const { nota, agente } = search;
  const ratingFilter = /^[1-5]$/.test(nota ?? "") ? Number(nota) : null;
  const agentFilter = agente && agente.length <= 40 ? agente : null;
  const [overview, settings] = await Promise.all([
    loadSatisfaction(
      tenantId,
      { from: range.from, to: endOf(range), rating: ratingFilter, agentId: agentFilter },
      { maskComments },
    ),
    getSurveySettings(tenantId),
  ]);
  return { overview, settings, ratingFilter, agentFilter };
}

async function loadCampaignData(tenantId: string, range: ReportRange, secao: string | undefined) {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId }, select: { status: true, metaWhatsappEnabled: true },
  });
  const showBroadcasts = Boolean(tenant?.status === "active" && tenant.metaWhatsappEnabled);
  const section: CampaignSection = showBroadcasts && secao !== "anuncios" ? "disparos" : "anuncios";
  if (section === "disparos") {
    return { showBroadcasts, section, broadcasts: await loadBroadcastCampaignReport(tenantId, range) };
  }
  const [report, settings, gapSettings] = await Promise.all([
    // "Tudo" não tem início: a conta toda, desde sempre.
    loadCampaignReport(tenantId, { from: range.from ?? new Date(0), to: endOf(range) }, { appointmentDetails: true }),
    getCampaignSettings(tenantId),
    prisma.knowledgeGapSettings.findUnique({ where: { tenantId }, select: { groupId: true, groupName: true } }),
  ]);
  const { groupId, groupName } = parseGapSettings(gapSettings);
  return { showBroadcasts, section, ads: { report, settings, questionsGroup: { id: groupId, name: groupName } } };
}
export type CampaignData = Awaited<ReturnType<typeof loadCampaignData>>;

/** Lê só o que a visão aberta mostra. A permissão já foi conferida pela página. */
export async function loadReportData({ tenantId, view, range, search, hasMonthly, affiliateId, impersonating }: {
  tenantId: string;
  view: View;
  range: ReportRange;
  search: ReportSearch;
  /** A conta tem algum mês publicado. */
  hasMonthly: boolean;
  affiliateId: string | null;
  impersonating: boolean;
}) {
  // Para quem não é da clínica (Mavellium personificando), o comentário chega mascarado.
  const satisfaction = view === "satisfacao" ? await loadSatisfactionData(tenantId, range, search, impersonating) : null;
  const campaigns = view === "campanhas" ? await loadCampaignData(tenantId, range, search.secao) : null;

  const [hasAnyData, financial, leadQuality, affiliateOverview] = await Promise.all([
    // Afiliados e campanhas não dependem de a conta ter conversas.
    hasMonthly || view === "afiliados" || view === "campanhas"
      ? true : prisma.lead.findFirst({ where: { tenantId, isTest: false, AND: [engagedLead] }, select: { id: true } }).then(Boolean),
    view === "financeiro" ? computeFinancialSummary(tenantId, range) : null,
    // "Agendou" segue a regra e as premissas do mensal (competência inteira herda a revisão).
    view === "leads" ? periodAssumptions(tenantId, range.from, endOf(range))
      .then((assumptions) => loadLeadQuality(tenantId, { from: range.from, to: endOf(range) }, { assumptions })) : null,
    view === "afiliados" && affiliateId ? getAffiliateOverview(affiliateId) : null,
  ]);
  return { hasAnyData, financial, leadQuality, affiliateOverview, satisfaction, campaigns };
}
export type ReportData = Awaited<ReturnType<typeof loadReportData>>;
