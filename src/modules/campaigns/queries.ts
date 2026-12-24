import type { Campaign, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { broadcastPeriodWhere, type CostPeriod } from "@/modules/broadcasts/cost-period";
import { statusWhere, type CampaignStatusFilter } from "./status";

/**
 * Leitura de campanhas. TODA consulta daqui leva `tenantId` no `where`, e quem
 * chama passa o que veio da sessão (`requireCampaignActor`) — nunca de URL ou
 * formulário. Uma conta não enxerga campanha de outra, nem pelo id.
 *
 * Nenhuma consulta filtra por "ativa": o filtro de status é só a lista da
 * tela. Campanha terminada continua existindo para os resultados.
 */

/**
 * Quem aparece num período (SDD custo-de-disparos): a campanha cujas datas
 * cruzam o período, a que teve disparo nele, ou o rascunho criado nele
 * (assim o rascunho sem data aparece logo após ser criado). Sem limites
 * ("Todo o período") não filtra nada.
 */
export function campaignPeriodWhere(tenantId: string, period: Pick<CostPeriod, "from" | "toExcl">): Prisma.CampaignWhereInput | null {
  const { from, toExcl } = period;
  if (!from && !toExcl) return null;
  const created = { ...(from ? { gte: from } : {}), ...(toExcl ? { lt: toExcl } : {}) };
  return {
    OR: [
      // Datas que cruzam o período (sem data de início não cruza nada).
      {
        AND: [
          toExcl ? { startsAt: { lt: toExcl } } : { startsAt: { not: null } },
          from ? { OR: [{ endsAt: null }, { endsAt: { gte: from } }] } : {},
        ],
      },
      { broadcasts: { some: { AND: [{ tenantId }, broadcastPeriodWhere(period)] } } },
      { OR: [{ activatedAt: null }, { startsAt: null }], createdAt: created },
    ],
  };
}

/**
 * Campanhas da conta, mais recentes primeiro. O filtro de status roda no banco
 * (`statusWhere`) com o `now` do servidor. A aba "Todas" não traz arquivadas.
 */
export async function listCampaigns(
  tenantId: string,
  options: { status?: CampaignStatusFilter; now?: Date; period?: CostPeriod | null } = {},
): Promise<Campaign[]> {
  const { status = "all", now = new Date(), period } = options;
  const inPeriod = period ? campaignPeriodWhere(tenantId, period) : null;
  return prisma.campaign.findMany({
    where: {
      tenantId,
      ...statusWhere(status, now),
      ...(inPeriod ? { AND: [inPeriod] } : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
}

export type CampaignWithCreator = Campaign & {
  createdBy: { name: string | null; email: string } | null;
  updatedBy: { name: string | null; email: string } | null;
};

/**
 * Uma campanha da conta, ou `null`: id que não existe e id de OUTRA conta são
 * indistinguíveis (a tela mostra "não encontrada" nos dois). Falha do banco
 * não vira `null` — sobe para o `error.tsx`, porque 404 por pane esconde o problema.
 */
export async function getCampaign(tenantId: string, id: string): Promise<CampaignWithCreator | null> {
  if (!id) return null;
  return prisma.campaign.findFirst({
    where: { id, tenantId },
    include: {
      createdBy: { select: { name: true, email: true } },
      updatedBy: { select: { name: true, email: true } },
    },
  });
}

/** Campanhas em vigor agora (ativas), para o topo da lista e o alerta de regra especial. */
export async function listRunningCampaigns(tenantId: string, now: Date = new Date()) {
  return prisma.campaign.findMany({
    where: { tenantId, ...statusWhere("active", now) },
    select: { id: true, name: true, endsAt: true, timezone: true, rules: true },
    orderBy: [{ endsAt: "asc" }, { id: "asc" }],
    take: 20,
  });
}

/** A conta tem a API oficial da Meta liberada? (Só então Disparos aparece como destino.) */
export async function hasMetaBroadcasts(tenantId: string): Promise<boolean> {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { metaWhatsappEnabled: true } });
  return tenant?.metaWhatsappEnabled === true;
}
