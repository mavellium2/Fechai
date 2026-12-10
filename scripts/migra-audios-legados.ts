import { parseArgs } from "node:util";
import * as dotenv from "dotenv";
import { prisma } from "../src/lib/prisma";
import { migrateLegacyAudio } from "../src/modules/voice/legacy-audio-migration";

dotenv.config({ quiet: true });

async function main() {
  const { values } = parseArgs({
    options: { conta: { type: "string" }, verificar: { type: "boolean" }, copiar: { type: "boolean" } },
  });
  if (!values.conta || (values.verificar && values.copiar)) {
    throw new Error("Use --conta ID com uma única opção: --verificar ou --copiar. Sem opção, gera o inventário.");
  }
  const mode = values.copiar ? "copiar" : values.verificar ? "verificar" : "inventario";
  const result = await migrateLegacyAudio(values.conta, mode);
  console.log(JSON.stringify({ modo: mode, ...result }));
  if (result.invalid || result.sourceMissing || result.conflicts || result.failures || result.copyPending) process.exitCode = 1;
}

main().catch(() => {
  console.error("Migração indisponível. Confira --conta ID, a conexão de banco e a configuração das zonas da Bunny.");
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
