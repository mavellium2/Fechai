import "dotenv/config";
import { parseArgs } from "node:util";
import { prisma } from "../src/lib/prisma";
import { verifyAuditRuntimeRole } from "./audit-runtime-role";

type IntegrityResult = {
  ok: boolean;
  sealed_count: bigint;
  legacy_count: bigint;
  head_sequence: bigint | null;
  head_hash: string | null;
  invalid_count: bigint;
};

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
    console.log(JSON.stringify({ execucao: permissions }));
    return permissions.ok ? 0 : 1;
  }

  const match = args.ancora?.match(/^([1-9][0-9]{0,18}):([a-f0-9]{64})$/);
  const sequence = match ? BigInt(match[1]) : null;
  if (args.ancora !== undefined && (sequence === null || sequence > BigInt("9223372036854775807"))) {
    console.error("Âncora inválida. Informe a sequência e o hash SHA-256 do último relatório confiável.");
    return 2;
  }

  const [result] = await prisma.$queryRaw<IntegrityResult[]>`
    SELECT * FROM public.verify_audit_integrity(${sequence}::bigint, ${match?.[2] ?? null}::text)
  `;
  if (!result) throw new Error("Resultado ausente.");

  console.log(JSON.stringify({
    integra: result.ok,
    selados: result.sealed_count.toString(),
    legados: result.legacy_count.toString(),
    inconsistencias: result.invalid_count.toString(),
    ancora: result.head_sequence !== null && result.head_hash ? `${result.head_sequence}:${result.head_hash}` : null,
  }));
  return result.ok ? 0 : 1;
}

main()
  .then((code) => { process.exitCode = code; })
  .catch(() => {
    console.error("Não foi possível verificar a auditoria. Confira a conexão e se o verificador foi instalado.");
    process.exitCode = 2;
  })
  .finally(() => prisma.$disconnect());
