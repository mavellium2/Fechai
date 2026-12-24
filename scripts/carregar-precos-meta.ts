import "dotenv/config";
import { prisma } from "../src/lib/prisma";

/**
 * Carrega a tabela de preços da Meta para o Brasil (em reais, milionésimos de
 * real: R$ 0,3217 = 321700). Idempotente: preço existente não é alterado. Mudança
 * de preço é uma linha nova com outro `validFrom`.
 *
 *   npx tsx scripts/carregar-precos-meta.ts
 */
const VALID_FROM = new Date("2026-10-01T03:00:00Z"); // 01/10/2026 00:00 em Brasília
const PRICES = [
  { category: "marketing", priceMicros: 321_700 },
  { category: "utility", priceMicros: 35_000 },
  { category: "authentication", priceMicros: 35_000 },
];

async function main() {
  let created = 0;
  for (const p of PRICES) {
    const key = { country: "BR", category: p.category, validFrom: VALID_FROM };
    const exists = await prisma.messagePrice.findUnique({
      where: { country_category_validFrom: key },
      select: { id: true },
    });
    if (exists) continue;
    await prisma.messagePrice.create({ data: { ...key, priceMicros: p.priceMicros } });
    created++;
  }
  console.log(`Preços criados: ${created} · já existentes: ${PRICES.length - created}`);
  console.warn(
    "ATENÇÃO: valores conferidos só em fonte secundária. Confira no arquivo oficial de preços da Meta antes de usar em produção.",
  );
}

main()
  .catch((e) => {
    console.error("Falha ao carregar preços:", e instanceof Error ? e.name : "erro");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
