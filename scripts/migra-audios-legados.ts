import { parseArgs } from "node:util";
import * as dotenv from "dotenv";
import { prisma } from "../src/lib/prisma";
import { migrateLegacyAudio } from "../src/modules/voice/legacy-audio-migration";

dotenv.config({ quiet: true });

async function main() {
  const { values } = parseArgs({
    options: {
      conta: { type: "string" }, verificar: { type: "boolean" }, copiar: { type: "boolean" },
      "verificar-bloqueio": { type: "boolean" }, finalizar: { type: "boolean" }, "confirmar-conta": { type: "string" },
    },
  });
  const modes = (["verificar", "copiar", "verificar-bloqueio", "finalizar"] as const).filter((key) => values[key]);
  if (!values.conta || modes.length > 1 || (values["confirmar-conta"] !== undefined && !values.finalizar)) {
    throw new Error("Use --conta ID com um único modo de migração.");
  }
  const mode = modes[0] ?? "inventario";
  const result = await migrateLegacyAudio(values.conta, mode, values["confirmar-conta"]);
  console.log(JSON.stringify({ modo: mode, ...result }));
  if (result.invalid || result.sourceMissing || result.conflicts || result.failures || result.copyPending
    || result.publicUnconfirmed || result.pendingFinalization) process.exitCode = 1;
}

main().catch(() => {
  console.error("Migração indisponível. Confira --conta ID, a conexão de banco e a configuração das zonas da Bunny.");
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
