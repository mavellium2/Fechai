import type { Metadata } from "next";
import { resolveCostPeriod } from "@/modules/broadcasts/cost-period";
import { requireCampaignActor } from "@/modules/campaigns/access";
import { loadCampaignCostSummary, loadCampaignCosts } from "@/modules/campaigns/cost";
import { formatDateTime } from "@/modules/campaigns/period";
import { listCampaigns, listRunningCampaigns } from "@/modules/campaigns/queries";
import { loadCampaignCounts } from "@/modules/campaigns/results";
import { hasSpecialRules, parseCampaignRules } from "@/modules/campaigns/rules";
import { parseStatusFilter } from "@/modules/campaigns/status";
import { toCampaignView } from "@/modules/campaigns/view";
import { CampaignsOverview } from "./CampaignsOverview";

export const metadata: Metadata = { title: "Campanhas" };

type Param = string | string[] | undefined;
const first = (value: Param) => (Array.isArray(value) ? value[0] : value);

export default async function CampanhasPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: Param; periodo?: Param; de?: Param; ate?: Param }>;
}) {
  const actor = await requireCampaignActor();
  const params = await searchParams;
  const status = parseStatusFilter(params.status);
  const de = first(params.de);
  const ate = first(params.ate);

  // Um `now` só para a lista, o status de cada linha e o período do custo.
  const now = new Date();
  const period = resolveCostPeriod({ periodo: first(params.periodo), de, ate }, now);
  const [campaigns, running, summary] = await Promise.all([
    listCampaigns(actor.tenantId, { status, now, period }),
    listRunningCampaigns(actor.tenantId, now),
    loadCampaignCostSummary(actor.tenantId, { status, period, now }),
  ]);
  const [numbers, costs] = await Promise.all([
    loadCampaignCounts(actor.tenantId, campaigns),
    loadCampaignCosts(actor.tenantId, campaigns.map((campaign) => campaign.id), period),
  ]);

  return (
    <CampaignsOverview
      campaigns={campaigns.map((campaign) => ({
        ...toCampaignView(campaign, now),
        numbers: numbers.get(campaign.id) ?? { leads: 0, scheduled: 0, attended: 0 },
        cost: costs.get(campaign.id) ?? { totalCents: 0, periodCents: 0, withoutCost: 0, broadcasts: 0, costedBroadcasts: 0 },
      }))}
      running={running.map((campaign) => ({
        id: campaign.id,
        name: campaign.name,
        until: campaign.endsAt ? formatDateTime(campaign.endsAt, campaign.timezone) : null,
        specialRules: hasSpecialRules(parseCampaignRules(campaign.rules)),
      }))}
      status={status}
      period={period}
      de={de}
      ate={ate}
      summary={summary}
      canEdit={actor.canEdit}
    />
  );
}
