import { ENCRYPTED_SECRET_PREFIX, encryptSecret, isEncryptionConfigured } from "../src/lib/crypto";
import { prisma } from "../src/lib/prisma";
import { systemScope } from "../src/lib/tenant-scope";

const legacyTokens = {
  OR: [
    { accessToken: { not: { startsWith: ENCRYPTED_SECRET_PREFIX } } },
    { refreshToken: { not: { startsWith: ENCRYPTED_SECRET_PREFIX } } },
  ],
};

async function main() {
  if (!process.argv.includes("--aplicar")) {
    const count = await prisma.calendarIntegration.count({ where: legacyTokens });
    console.log(`Conexões com tokens legados: ${count}. Use --aplicar para cifrar.`);
    return;
  }

  if (!isEncryptionConfigured()) {
    console.error("Configure ENCRYPTION_KEY com a mesma chave usada pelo web e pelo worker.");
    process.exitCode = 1;
    return;
  }

  let after = "";
  let changed = 0;
  let skipped = 0;
  for (;;) {
    const batch = await prisma.calendarIntegration.findMany({
      where: { ...legacyTokens, id: { gt: after } },
      orderBy: { id: "asc" },
      select: { id: true, tenantId: true, accessToken: true, refreshToken: true },
      take: 100,
    });
    if (!batch.length) break;

    for (const { id, tenantId, accessToken, refreshToken } of batch) {
      const { count } = await prisma.calendarIntegration.updateMany({
        where: { id, tenantId, accessToken, refreshToken },
        data: {
          accessToken: accessToken.startsWith(ENCRYPTED_SECRET_PREFIX) ? accessToken : encryptSecret(accessToken),
          refreshToken: refreshToken
            ? (refreshToken.startsWith(ENCRYPTED_SECRET_PREFIX) ? refreshToken : encryptSecret(refreshToken))
            : null,
        },
      });
      changed += count;
      skipped += 1 - count;
      after = id;
    }
  }

  const remaining = await prisma.calendarIntegration.count({ where: legacyTokens });
  console.log(`Conexões atualizadas: ${changed}. Alteradas em paralelo: ${skipped}. Ainda com tokens legados: ${remaining}.`);
  if (remaining) process.exitCode = 1;
}

systemScope("migração de credenciais legadas do Google Agenda", main)
  .catch(() => {
    console.error("Falha na migração do Google Agenda. É possível rodar novamente.");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
