import { PrismaClient } from "@prisma/client";
import { enforceTenantScope } from "@/lib/tenant-scope";

// Prisma singleton — evita múltiplas conexões em dev (hot reload).
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/**
 * O client leva a extensão de escopo por conta (SEG-02, ver `tenant-scope.ts`).
 * A extensão só confere a consulta e a repassa intacta, então o tipo exportado
 * continua `PrismaClient` e nenhuma chamada muda.
 */
function createPrismaClient(): PrismaClient {
  const base = new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });
  return base.$extends({
    name: "tenant-scope",
    query: {
      $allModels: {
        $allOperations({ model, operation, args, query }) {
          enforceTenantScope(model, operation, args);
          return query(args);
        },
      },
    },
  }) as unknown as PrismaClient;
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
