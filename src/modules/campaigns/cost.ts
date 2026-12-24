import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { loadBroadcastCosts, sumBroadcastCosts, type BroadcastCost } from "@/modules/broadcasts/cost";
import { broadcastPeriodWhere, type CostPeriod } from "@/modules/broadcasts/cost-period";
import { statusWhere, type CampaignStatusFilter } from "./status";

/**
 * Custo dos disparos ligados às campanhas (SDD custo-de-disparos, seção 3).
 *
 * A conta é a de `broadcasts/cost.ts` — a mesma da lista de Disparos —, só
 * reagrupada pela campanha: cada disparo já chega arredondado e a campanha soma
 * esses valores. Nenhuma conta nova de preço mora aqui. Toda consulta leva
 * `tenantId`. Não inclui gasto com anúncios (isso é o "Investimento em mídia").
 */

export type CampaignCost = {
  /** Todos os disparos da campanha, de qualquer data. */
  totalCents: number;
  /** Só os disparos cuja data cai no período escolhido. */
  periodCents: number;
  /** Disparos (do total) com entrega sem custo registrado. */
  withoutCost: number;
  /** Quantidade de disparos ligados à campanha. */
  broadcasts: number;
  /** Disparos com pelo menos uma entrega com custo gravado. */
  costedBroadcasts: number;
};

const EMPTY = { campaignId: "", costCents: 0, testCents: 0, sent: 0, delivered: 0, uncosted: 0, tests: 0 } satisfies BroadcastCost;

/** O custo de cada disparo cai em "gravado" quando alguma entrega tem custo. */
const hasRecordedCost = (cost: BroadcastCost) => cost.delivered - cost.uncosted > 0;

/**
 * Custo por campanha (id da campanha → custo), numa passada só para todas as
 * campanhas pedidas. `period` null/sem limites: o período é o total.
 */
export async function loadCampaignCosts(
  tenantId: string,
  campaignIds: string[],
  period: CostPeriod | null = null,
): Promise<Map<string, CampaignCost>> {
  const result = new Map<string, CampaignCost>();
  if (!campaignIds.length) return result;
  const scope: Prisma.BroadcastCampaignWhereInput = { tenantId, campaignId: { in: campaignIds } };
  const limited = period !== null && (period.from !== null || period.toExcl !== null);
  const [broadcasts, inPeriod, costs] = await Promise.all([
    prisma.broadcastCampaign.findMany({ where: scope, select: { id: true, campaignId: true } }),
    limited
      ? prisma.broadcastCampaign.findMany({ where: { AND: [scope, broadcastPeriodWhere(period)] }, select: { id: true } })
      : Promise.resolve(null),
    loadBroadcastCosts(tenantId, scope),
  ]);
  const periodIds = inPeriod ? new Set(inPeriod.map((row) => row.id)) : null;

  const byCampaign = new Map<string, { all: BroadcastCost[]; period: BroadcastCost[] }>();
  for (const row of broadcasts) {
    if (!row.campaignId) continue;
    const group = byCampaign.get(row.campaignId) ?? { all: [], period: [] };
    const cost = costs.get(row.id) ?? { ...EMPTY, campaignId: row.id };
    group.all.push(cost);
    if (!periodIds || periodIds.has(row.id)) group.period.push(cost);
    byCampaign.set(row.campaignId, group);
  }
  for (const id of campaignIds) {
    const group = byCampaign.get(id) ?? { all: [], period: [] };
    const total = sumBroadcastCosts(group.all);
    result.set(id, {
      totalCents: total.totalCents,
      periodCents: sumBroadcastCosts(group.period).totalCents,
      withoutCost: total.withoutCost,
      broadcasts: group.all.length,
      costedBroadcasts: group.all.filter(hasRecordedCost).length,
    });
  }
  return result;
}

export type CampaignCostSummary = {
  /** Gasto do período de todas as campanhas da aba (arquivadas só entram na aba "Todas"). */
  totalCents: number;
  /** Parte do total que veio de campanhas arquivadas; só na aba "Todas". */
  archivedCents: number;
  /** Disparos do período sem custo registrado. */
  withoutCost: number;
};

/**
 * Total do topo da tela: soma, já arredondada por disparo, dos disparos do
 * período ligados a campanhas. A aba "Todas" não lista arquivadas, mas o gasto
 * delas entra aqui. As outras abas somam só a própria situação.
 */
export async function loadCampaignCostSummary(
  tenantId: string,
  options: { status: CampaignStatusFilter; period: CostPeriod; now: Date },
): Promise<CampaignCostSummary> {
  const { status, period, now } = options;
  const inPeriod = broadcastPeriodWhere(period);
  const sumOf = async (campaign: Prisma.CampaignWhereInput) => {
    const costs = await loadBroadcastCosts(tenantId, {
      AND: [{ tenantId, campaignId: { not: null }, campaign: { is: { tenantId, ...campaign } } }, inPeriod],
    });
    return sumBroadcastCosts(costs.values());
  };
  if (status === "all") {
    const [live, archived] = await Promise.all([sumOf({ archivedAt: null }), sumOf({ archivedAt: { not: null } })]);
    return {
      totalCents: live.totalCents + archived.totalCents,
      archivedCents: archived.totalCents,
      withoutCost: live.withoutCost + archived.withoutCost,
    };
  }
  const only = await sumOf(statusWhere(status, now));
  return { totalCents: only.totalCents, archivedCents: 0, withoutCost: only.withoutCost };
}
