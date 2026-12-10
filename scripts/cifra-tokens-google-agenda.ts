import { parseArgs } from "node:util";
import type { Prisma } from "@prisma/client";
import * as dotenv from "dotenv";
import { decryptSecret, ENCRYPTED_SECRET_PREFIX, encryptSecret, isEncryptionConfigured } from "../src/lib/crypto";
import { prisma } from "../src/lib/prisma";
import { systemScope } from "../src/lib/tenant-scope";

dotenv.config({ quiet: true });

const BATCH_SIZE = 100;
const legacyTokens = {
  OR: [
    { accessToken: { not: { startsWith: ENCRYPTED_SECRET_PREFIX } } },
    { refreshToken: { not: { startsWith: ENCRYPTED_SECRET_PREFIX } } },
  ],
} satisfies Prisma.CalendarIntegrationWhereInput;

async function* connections(where?: Prisma.CalendarIntegrationWhereInput) {
  let after = "";
  for (;;) {
    const batch = await prisma.calendarIntegration.findMany({
      where: { ...where, provider: "google", id: { gt: after } },
      orderBy: { id: "asc" },
      select: { id: true, tenantId: true, accessToken: true, refreshToken: true },
      take: BATCH_SIZE,
    });
    for (const connection of batch) yield connection;
    if (batch.length < BATCH_SIZE) return;
    after = batch[batch.length - 1].id;
  }
}

function tokenState(value: string) {
  if (!value) return "invalid";
  if (!value.startsWith(ENCRYPTED_SECRET_PREFIX)) return "legacy";
  return decryptSecret(value) ? "valid" : "invalid";
}

async function verify() {
  const result = { verified: 0, legacy: 0, invalid: 0 };
  for await (const { accessToken, refreshToken } of connections()) {
    const access = tokenState(accessToken);
    const refresh = refreshToken === null ? "valid" : refreshToken === "" ? "legacy" : tokenState(refreshToken);
    if (access === "invalid" || refresh === "invalid") result.invalid++;
    else if (access === "legacy" || refresh === "legacy") result.legacy++;
    else result.verified++;
  }
  console.log(`Conexões verificadas: ${result.verified}. Legadas: ${result.legacy}. Credenciais ilegíveis: ${result.invalid}.`);
  return result;
}

function encryptLegacy(value: string): string {
  const state = tokenState(value);
  if (state === "invalid") throw new Error("Credencial ilegível.");
  return state === "legacy" ? encryptSecret(value) : value;
}

async function main() {
  const { values } = parseArgs({ options: { aplicar: { type: "boolean" }, verificar: { type: "boolean" } } });
  if (values.aplicar && values.verificar) {
    console.error("Escolha somente --aplicar ou --verificar.");
    process.exitCode = 1;
    return;
  }
  if (!values.aplicar && !values.verificar) {
    const count = await prisma.calendarIntegration.count({ where: { ...legacyTokens, provider: "google" } });
    console.log(`Conexões com tokens legados: ${count}. Use --verificar para conferir as credenciais.`);
    return;
  }
  if (!isEncryptionConfigured()) {
    console.error("Configure ENCRYPTION_KEY com a mesma chave usada pelo web e pelo worker.");
    process.exitCode = 1;
    return;
  }

  const before = await verify();
  if (before.invalid || (values.verificar && before.legacy)) process.exitCode = 1;
  if (values.verificar || before.invalid) {
    if (before.invalid && values.aplicar) {
      console.error("Migração interrompida. Confira a chave ou reconecte as agendas com credenciais ilegíveis.");
    }
    return;
  }

  let changed = 0;
  let skipped = 0;
  for await (const { id, tenantId, accessToken, refreshToken } of connections(legacyTokens)) {
    const { count } = await prisma.calendarIntegration.updateMany({
      where: { id, tenantId, provider: "google", accessToken, refreshToken },
      data: {
        accessToken: encryptLegacy(accessToken),
        refreshToken: refreshToken ? encryptLegacy(refreshToken) : null,
      },
    });
    changed += count;
    skipped += 1 - count;
  }
  console.log(`Conexões atualizadas: ${changed}. Alteradas em paralelo: ${skipped}.`);
  const after = await verify();
  if (after.legacy || after.invalid) process.exitCode = 1;
}

systemScope("migração de credenciais legadas do Google Agenda", main)
  .catch(() => {
    console.error("Falha na migração do Google Agenda. É possível rodar novamente.");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
