import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { ensurePrimaryUnit } from "../src/modules/units/units";

/**
 * SEG-07: garante a "Unidade principal" em todas as contas e passa para ela os
 * números de WhatsApp de antes das unidades (`WhatsappInstance.unitId` nulo).
 *
 * O app já faz isso sozinho na primeira leitura de cada conta
 * (`ensurePrimaryUnit`); este script faz para todas de uma vez. É o passo antes
 * de tornar `WhatsappInstance.unitId` obrigatório no schema: só com zero linhas
 * sem unidade o `db push` dessa mudança passa sem perda de dados.
 *
 * Simula por padrão; grava só com `--apply`. A saída tem só ids e contagens.
 *
 *   npx tsx scripts/unidade-principal.ts           # simula
 *   npx tsx scripts/unidade-principal.ts --apply   # grava
 */
const apply = process.argv.includes("--apply");
const db = new PrismaClient();

async function main() {
  const tenants = await db.tenant.findMany({ select: { id: true } });
  let withoutPrimary = 0;
  let orphanRows = 0;
  for (const { id } of tenants) {
    const [primary, orphans] = await Promise.all([
      db.unit.count({ where: { tenantId: id, isPrimary: true } }),
      db.whatsappInstance.count({ where: { tenantId: id, unitId: null } }),
    ]);
    if (primary && !orphans) continue;
    if (!primary) withoutPrimary++;
    orphanRows += orphans;
    console.log(`${id}: ${primary ? "tem principal" : "sem principal"}, ${orphans} número(s) sem unidade`);
    // A mesma função do app: trava por conta, cria uma principal só e adota as linhas.
    if (apply) await ensurePrimaryUnit(id);
  }
  const left = await db.whatsappInstance.count({ where: { unitId: null } });
  console.log(
    `\n${tenants.length} contas; ${withoutPrimary} sem unidade principal; ${orphanRows} número(s) sem unidade.` +
      (apply ? ` Depois de gravar: ${left} número(s) ainda sem unidade.` : " Nada foi gravado (use --apply)."),
  );
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : "Falha ao preparar as unidades.");
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
