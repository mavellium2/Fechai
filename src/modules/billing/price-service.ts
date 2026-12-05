import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { calendarDateLabel, isCalendarDate } from "@/lib/calendar-date";
import { formatBRL } from "@/lib/format";

/** Valores combinados com a conta. Quem chama já conferiu `requireSuperadmin`. */

export const priceSchema = z.object({
  /** Em centavos; zero é cortesia. */
  priceCents: z.number().int().min(0, "Informe o valor").max(100_000_000),
  startsOn: z.string().refine(isCalendarDate, "Informe a partir de quando"),
  note: z.string().trim().max(200).transform((value) => value || null),
});
export type PriceInput = z.input<typeof priceSchema>;

export const priceText = (entry: { priceCents: number; startsOn: string }) => `${formatBRL(entry.priceCents)} a partir de ${calendarDateLabel(entry.startsOn)}`;

export const listPrices = (tenantId: string) => prisma.tenantPrice.findMany({ where: { tenantId }, orderBy: { startsOn: "desc" } });

/** Um valor por data: registrar de novo a mesma data corrige o anterior. */
export async function savePrice(tenantId: string, data: z.output<typeof priceSchema>, actorLabel: string) {
  const { startsOn, ...rest } = data;
  await prisma.tenantPrice.upsert({
    where: { tenantId_startsOn: { tenantId, startsOn } },
    create: { tenantId, startsOn, ...rest, createdByLabel: actorLabel },
    update: { ...rest, createdByLabel: actorLabel },
  });
}

export async function removePrice(tenantId: string, id: string) {
  const entry = await prisma.tenantPrice.findFirst({ where: { id, tenantId } });
  if (!entry) return null;
  await prisma.tenantPrice.deleteMany({ where: { id, tenantId } });
  return entry;
}
