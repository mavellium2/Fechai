import { prisma } from "@/lib/prisma";
import type { Area } from "./areas";

/** Soma uma abertura de tela na hora cheia: guarda quando e onde, nunca o conteúdo. */
export async function recordVisit(input: { tenantId: string; userId: string; area: Area; now?: Date }) {
  const { tenantId, userId, area } = input;
  const hour = new Date(input.now ?? Date.now());
  hour.setUTCMinutes(0, 0, 0);
  await prisma.usageHit.upsert({
    where: { tenantId_userId_area_hour: { tenantId, userId, area, hour } },
    create: { tenantId, userId, area, hour },
    update: { views: { increment: 1 } },
  });
}
