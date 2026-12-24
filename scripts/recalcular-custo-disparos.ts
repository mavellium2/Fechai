import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { settleRecipientCost } from "../src/modules/broadcasts/cost";

/**
 * Recalcula o custo de mensagens entregues, com cobrança informada e sem custo.
 * Rode depois de cadastrar um preço que faltava. Idempotente: quem já tem custo
 * não é tocado. Imprime só contagens.
 *
 *   npx tsx scripts/recalcular-custo-disparos.ts
 */
const BATCH = 500;

async function main() {
  let cursor: string | undefined;
  let examined = 0;
  let costed = 0;
  for (;;) {
    const rows = await prisma.broadcastRecipient.findMany({
      where: {
        costMicros: null,
        pricingType: { not: null },
        OR: [{ deliveredAt: { not: null } }, { readAt: { not: null } }],
      },
      select: { id: true, campaign: { select: { tenantId: true } } },
      orderBy: { id: "asc" },
      take: BATCH,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (!rows.length) break;
    for (const r of rows) await settleRecipientCost(r.campaign.tenantId, r.id);
    examined += rows.length;
    cursor = rows[rows.length - 1].id;
    const ids = rows.map((r) => r.id);
    costed += await prisma.broadcastRecipient.count({
      where: { id: { in: ids }, costMicros: { not: null } },
    });
  }
  console.log(`Mensagens examinadas: ${examined}`);
  console.log(`Com custo gravado: ${costed}`);
  console.log(`Ainda sem preço cadastrado: ${examined - costed}`);
}

main()
  .catch((e) => {
    console.error("Falha no recálculo:", e instanceof Error ? e.name : "erro");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
