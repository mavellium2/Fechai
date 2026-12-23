import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { migrateAgentFactsToProfile } from "../src/modules/business-profile/migrate";

/**
 * Monta o Perfil do negócio das contas existentes com o que o agente principal já tem
 * (informações do negócio e expediente da agenda).
 *
 *   npx tsx scripts/migra-perfil-do-negocio.ts [--tenant <id>] [--apply]
 *
 * Sem `--apply` só simula. Nunca sobrescreve campo do Perfil que já tem valor e não
 * apaga nada do agente. A saída tem só contagens por conta, nenhum valor.
 */
function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const apply = process.argv.includes("--apply");
  const only = arg("tenant");
  const tenants = await prisma.tenant.findMany({ where: only ? { id: only } : {}, select: { id: true }, orderBy: { createdAt: "asc" } });
  console.log(`${apply ? "APLICANDO" : "Simulação"}: ${tenants.length} conta(s).`);

  const total = { accounts: 0, withChanges: 0, fields: 0, kept: 0, errors: 0 };
  for (const { id } of tenants) {
    const r = await migrateAgentFactsToProfile(id, { dryRun: !apply });
    total.accounts++;
    total.kept += r.kept.length;
    total.errors += r.errors.length;
    if (r.filled.length) {
      total.withChanges++;
      total.fields += r.filled.length;
    }
    if (r.filled.length || r.kept.length || r.errors.length) {
      console.log(`${id}: preenche [${r.filled.join(", ")}] · mantém [${r.kept.join(", ")}] · itens ${JSON.stringify(r.counts)}${r.errors.length ? ` · ERRO ${r.errors.length}` : ""}`);
    }
  }
  console.log(`Total: ${total.accounts} conta(s), ${total.withChanges} com o que preencher (${total.fields} campos), ${total.kept} campos mantidos, ${total.errors} erro(s).`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
