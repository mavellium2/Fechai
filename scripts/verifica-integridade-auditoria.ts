import "dotenv/config";
import { parseArgs } from "node:util";
import { prisma } from "../src/lib/prisma";
import { notifyAuditFailure } from "../src/modules/audit/alert";
import { parseAuditAnchor, verifyAuditIntegrity } from "../src/modules/audit/integrity";
import { verifyAuditRuntimeRole } from "../src/modules/audit/runtime-role";

const usage = "Uso: npx tsx scripts/verifica-integridade-auditoria.ts [--ancora SEQUENCIA:HASH | --papel-execucao]";

async function main(): Promise<number> {
  let args: { ancora?: string; "papel-execucao"?: boolean; help?: boolean };
  try {
    args = parseArgs({
      options: { ancora: { type: "string" }, "papel-execucao": { type: "boolean" }, help: { type: "boolean", short: "h" } },
    }).values;
  } catch {
    console.error(usage);
    return 2;
  }
  if (args.help) {
    console.log(usage);
    return 0;
  }
  if (args["papel-execucao"]) {
    if (args.ancora !== undefined) {
      console.error(usage);
      return 2;
    }
    const permissions = await verifyAuditRuntimeRole(prisma);
    if (!permissions.ok) await notifyAuditFailure("permissions");
    console.log(JSON.stringify({ execucao: permissions }));
    return permissions.ok ? 0 : 1;
  }

  const anchor = parseAuditAnchor(args.ancora);
  if (!anchor) {
    console.error("Âncora inválida. Informe a sequência e o hash SHA-256 do último relatório confiável.");
    return 2;
  }

  const result = await verifyAuditIntegrity(prisma, anchor);
  console.log(JSON.stringify(result));
  return result.integra ? 0 : 1;
}

main()
  .then((code) => { process.exitCode = code; })
  .catch(async () => {
    await notifyAuditFailure("unavailable");
    console.error("Não foi possível verificar a auditoria. Confira a conexão e se o verificador foi instalado.");
    process.exitCode = 2;
  })
  .finally(() => prisma.$disconnect());
