import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logProtectedFailure } from "@/lib/protected-log";

/**
 * Custo dos disparos (SDD custo-de-disparos). O preço fica em milionésimos de
 * real; o arredondamento para centavos acontece uma vez, no total de cada
 * disparo. Toda soma de custo sai daqui: nenhuma tela faz conta própria.
 */

const COUNTRY = "BR";
const MICROS_PER_CENT = 10_000;

/**
 * Preço em milionésimos. 0 para tipo gratuito (tudo que não for "regular"),
 * null quando a tabela não tem preço (nunca confundir com R$ 0,00).
 */
export async function priceFor(
  category: string | null,
  type: string | null,
  country: string,
  at: Date,
): Promise<number | null> {
  if (!type) return null;
  if (type !== "regular") return 0;
  if (!category) return null;
  const row = await prisma.messagePrice.findFirst({
    where: { country, category, validFrom: { lte: at } },
    orderBy: { validFrom: "desc" },
    select: { priceMicros: true },
  });
  return row ? row.priceMicros : null;
}

/**
 * Grava o custo uma vez, só com entrega confirmada (entregue ou lida) e cobrança
 * informada. `costMicros: null` no `where` impede gravar duas vezes. Nunca lança.
 */
export async function settleRecipientCost(
  tenantId: string,
  recipientId: string,
): Promise<void> {
  try {
    const r = await prisma.broadcastRecipient.findFirst({
      where: { id: recipientId, campaign: { tenantId }, costMicros: null },
      select: {
        pricingCategory: true,
        pricingType: true,
        deliveredAt: true,
        readAt: true,
      },
    });
    const at = r?.deliveredAt ?? r?.readAt;
    if (!r || !at || !r.pricingType) return;
    const micros = await priceFor(r.pricingCategory, r.pricingType, COUNTRY, at);
    if (micros === null) {
      logProtectedFailure("[disparos] categoria sem preço cadastrado");
      return;
    }
    await prisma.broadcastRecipient.updateMany({
      where: { id: recipientId, campaign: { tenantId }, costMicros: null },
      data: { costMicros: micros, costedAt: new Date() },
    });
  } catch {
    logProtectedFailure("[disparos] falha ao calcular o custo da mensagem");
  }
}

export type BroadcastCost = {
  campaignId: string;
  /** Total do disparo, testes inclusos (a Meta cobra); arredondado uma vez. */
  costCents: number;
  /** A parte de `costCents` que veio de testes ("Inclui R$ X de testes"). */
  testCents: number;
  sent: number;
  /** Não-teste, entregue ou lido. */
  delivered: number;
  /** Não-teste entregues sem `costMicros`. */
  uncosted: number;
  /** Mensagens de teste enviadas. */
  tests: number;
};

type Row = {
  campaignId: string;
  isTest: boolean;
  sent: number;
  delivered: number;
  uncosted: number;
  micros: number;
};

/** Agrupa no banco por disparo e tipo (teste ou não); não carrega destinatários. */
async function groupCosts(
  tenantId: string,
  campaignWhere: Prisma.BroadcastCampaignWhereInput,
): Promise<Row[]> {
  const campaign: Prisma.BroadcastCampaignWhereInput = {
    AND: [campaignWhere, { tenantId }],
  };
  const sentRows = await prisma.broadcastRecipient.groupBy({
    by: ["campaignId", "isTest"],
    where: { campaign, status: "sent" },
    _count: { _all: true },
  });
  const deliveredRows = await prisma.broadcastRecipient.groupBy({
    by: ["campaignId", "isTest"],
    where: {
      campaign,
      OR: [{ deliveredAt: { not: null } }, { readAt: { not: null } }],
    },
    _count: { _all: true },
    _sum: { costMicros: true },
  });
  const uncostedRows = await prisma.broadcastRecipient.groupBy({
    by: ["campaignId", "isTest"],
    where: {
      campaign,
      costMicros: null,
      OR: [{ deliveredAt: { not: null } }, { readAt: { not: null } }],
    },
    _count: { _all: true },
  });
  const rows = new Map<string, Row>();
  const row = (campaignId: string, isTest: boolean) => {
    const key = `${campaignId}:${isTest}`;
    let r = rows.get(key);
    if (!r) rows.set(key, (r = { campaignId, isTest, sent: 0, delivered: 0, uncosted: 0, micros: 0 }));
    return r;
  };
  for (const g of sentRows) row(g.campaignId, g.isTest).sent = g._count._all;
  for (const g of deliveredRows) {
    const r = row(g.campaignId, g.isTest);
    r.delivered = g._count._all;
    r.micros = g._sum.costMicros ?? 0;
  }
  for (const g of uncostedRows) row(g.campaignId, g.isTest).uncosted = g._count._all;
  return [...rows.values()];
}

/**
 * Custo por disparo. Disparo sem destinatários pode faltar no Map: quem lê trata
 * como zero. `tenantId` é sempre imposto, em cima do filtro recebido.
 */
export async function loadBroadcastCosts(
  tenantId: string,
  where: Prisma.BroadcastCampaignWhereInput = {},
): Promise<Map<string, BroadcastCost>> {
  const out = new Map<string, BroadcastCost>();
  const micros = new Map<string, { all: number; tests: number }>();
  for (const r of await groupCosts(tenantId, where)) {
    const cost =
      out.get(r.campaignId) ??
      { campaignId: r.campaignId, costCents: 0, testCents: 0, sent: 0, delivered: 0, uncosted: 0, tests: 0 };
    const sum = micros.get(r.campaignId) ?? { all: 0, tests: 0 };
    sum.all += r.micros;
    if (r.isTest) {
      sum.tests += r.micros;
      cost.tests = r.sent;
    } else {
      cost.sent = r.sent;
      cost.delivered = r.delivered;
      cost.uncosted = r.uncosted;
    }
    micros.set(r.campaignId, sum);
    out.set(r.campaignId, cost);
  }
  // Um único arredondamento por disparo, sobre o total com os testes.
  for (const [id, cost] of out) {
    const sum = micros.get(id)!;
    cost.costCents = Math.round(sum.all / MICROS_PER_CENT);
    cost.testCents = Math.round(sum.tests / MICROS_PER_CENT);
  }
  return out;
}

/** Soma os disparos já arredondados, para a soma dos cards bater com o total. */
export function sumBroadcastCosts(costs: Iterable<BroadcastCost>): {
  totalCents: number;
  testCents: number;
  withoutCost: number;
} {
  let totalCents = 0,
    testCents = 0,
    withoutCost = 0;
  for (const c of costs) {
    totalCents += c.costCents;
    testCents += c.testCents;
    if (c.uncosted > 0) withoutCost++;
  }
  return { totalCents, testCents, withoutCost };
}
