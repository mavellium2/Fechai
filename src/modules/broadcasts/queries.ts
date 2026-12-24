import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getBroadcastWorkerHealth } from "./health";
import { broadcastFunnel, broadcastFunnelSelect, loadBroadcastAttendance } from "./funnel";
import type { BroadcastTemplate } from "@/modules/whatsapp/template";
import { broadcastPeriodWhere, resolveCostPeriod } from "./cost-period";
import { loadBroadcastCosts, sumBroadcastCosts, type BroadcastCost } from "./cost";

export type BroadcastFilter = {
  query?: string;
  status?: string;
  /** Período do custo (`periodo`, `de`, `ate`); padrão: este mês. */
  period?: { periodo?: string; de?: string; ate?: string };
  page?: number;
};

const CAMPAIGN_STATUSES = ["draft", "queued", "paused", "completed", "cancelled"];

const summarySelect = {
  id: true,
  name: true,
  status: true,
  createdAt: true,
  error: true,
  retryOfCampaignId: true,
  scheduledAt: true,
  timezone: true,
  windowStart: true,
  windowEnd: true,
  nextAttemptAt: true,
  confirmedByLabel: true,
  confirmedAt: true,
  finishedAt: true,
  template: true,
  recipients: {
    where: { isTest: false },
    select: broadcastFunnelSelect,
  },
} satisfies Prisma.BroadcastCampaignSelect;

type CampaignRow = Prisma.BroadcastCampaignGetPayload<{
  select: typeof summarySelect;
}>;

/** Contagens de um disparo, sem testes. A mesma conta para a lista e o detalhe. */
function summarize({
  recipients,
  createdAt,
  scheduledAt,
  nextAttemptAt,
  confirmedAt,
  finishedAt,
  template,
  ...campaign
}: CampaignRow, attended?: ReadonlySet<string>) {
  return {
    ...campaign,
    templateName: (template as BroadcastTemplate | null)?.name ?? "",
    createdAt: createdAt.toISOString(),
    scheduledAt: scheduledAt?.toISOString() ?? null,
    nextAttemptAt: nextAttemptAt.toISOString(),
    confirmedAt: confirmedAt?.toISOString() ?? null,
    finishedAt: finishedAt?.toISOString() ?? null,
    ...broadcastFunnel(recipients, attended),
  };
}

/** O filtro inteiro da lista; o total de custo usa exatamente este `where`. */
function listWhere(tenantId: string, filter: BroadcastFilter, period: Prisma.BroadcastCampaignWhereInput) {
  const status = CAMPAIGN_STATUSES.includes(filter.status ?? "")
    ? filter.status
    : undefined;
  const where: Prisma.BroadcastCampaignWhereInput = {
    tenantId,
    ...(filter.query
      ? {
          name: {
            contains: String(filter.query).slice(0, 100),
            mode: "insensitive",
          },
        }
      : {}),
    ...period,
    // Rascunho descartado (cancelado sem nunca ter sido confirmado) só aparece
    // quando a pessoa filtra por cancelados.
    ...(status
      ? { status }
      : { NOT: { status: "cancelled", confirmedAt: null } }),
  };
  return where;
}

export async function listBroadcastPage(
  tenantId: string,
  filter: BroadcastFilter = {},
) {
  const period = resolveCostPeriod(filter.period);
  const where = listWhere(tenantId, filter, broadcastPeriodWhere(period));
  const total = await prisma.broadcastCampaign.count({ where });
  const pages = Math.max(1, Math.ceil(total / 20));
  const page = Math.min(
    pages,
    Math.max(1, Number.isInteger(filter.page) ? filter.page! : 1),
  );
  const [campaigns, health, active, costs] = await Promise.all([
    prisma.broadcastCampaign.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 20,
      skip: (page - 1) * 20,
      select: summarySelect,
    }),
    getBroadcastWorkerHealth(),
    prisma.broadcastCampaign.count({ where: { tenantId, status: "queued" } }),
    // Um agrupamento no banco para o filtro inteiro: serve ao card e ao total.
    loadBroadcastCosts(tenantId, where),
  ]);
  return {
    items: campaigns.map((campaign) => withCost(summarize(campaign), costs.get(campaign.id))),
    page,
    pages,
    total,
    health,
    active,
    period: { key: period.key, label: period.label },
    costTotal: sumBroadcastCosts(costs.values()),
  };
}

const withCost = <T extends object>(item: T, cost: BroadcastCost | undefined) => ({
  ...item,
  cost,
});

/** Um disparo da conta, com as mesmas contagens da lista. */
export async function getBroadcastSummary(tenantId: string, id: string) {
  const campaign = await prisma.broadcastCampaign.findFirst({
    where: { id, tenantId },
    select: summarySelect,
  });
  if (!campaign) return null;
  const [attended, costs] = await Promise.all([
    loadBroadcastAttendance(tenantId, campaign.recipients),
    loadBroadcastCosts(tenantId, { id, tenantId }),
  ]);
  return withCost(summarize(campaign, attended), costs.get(id));
}

export async function listBroadcasts(tenantId: string) {
  return (await listBroadcastPage(tenantId)).items;
}
export type BroadcastPage = Awaited<ReturnType<typeof listBroadcastPage>>;
export type BroadcastSummary = BroadcastPage["items"][number];
