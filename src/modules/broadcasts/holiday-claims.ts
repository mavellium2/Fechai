/**
 * Reserva da frase de data comemorativa: uma por pessoa, registrada em
 * ReportEvent (kind "holiday_greeting", sem mudança de schema). A chave única
 * `dedupKey` é o que impede o agente e o disparo final de repetirem a frase.
 */
import { prisma } from "@/lib/prisma";
import { logProtectedFailure } from "@/lib/protected-log";
import { inHolidaySeason } from "@/modules/broadcasts/holiday-phrase";
import { findHoliday, holidayCampaignPrefix, nextHolidayDate, type Holiday } from "@/modules/broadcasts/holidays";

export const HOLIDAY_GREETING_KIND = "holiday_greeting";

export type HolidayClaim = {
  tenantId: string;
  conversationId: string;
  leadId: string;
  holidayKey: string;
  year: number;
  via: "agent" | "broadcast";
};

export function holidayGreetingKey(tenantId: string, holidayKey: string, year: number, leadId: string): string {
  return `holiday:${tenantId}:${holidayKey}:${year}:${leadId}`;
}

/** true só para quem criou a reserva; duplicada ou com erro devolve false. */
export async function claimHolidayGreeting(i: HolidayClaim): Promise<boolean> {
  try {
    await prisma.reportEvent.create({
      data: {
        tenantId: i.tenantId, conversationId: i.conversationId, kind: HOLIDAY_GREETING_KIND,
        dedupKey: holidayGreetingKey(i.tenantId, i.holidayKey, i.year, i.leadId),
      },
    });
    return true;
  } catch (e) {
    if ((e as { code?: string } | null)?.code !== "P2002") logProtectedFailure("[holiday] reserva da frase não registrada");
    return false;
  }
}

/** Desfaz a reserva quando a mensagem não saiu. */
export async function releaseHolidayGreeting(i: HolidayClaim): Promise<void> {
  try {
    await prisma.reportEvent.deleteMany({
      where: { tenantId: i.tenantId, dedupKey: holidayGreetingKey(i.tenantId, i.holidayKey, i.year, i.leadId) },
    });
  } catch {
    logProtectedFailure("[holiday] reserva da frase não desfeita");
  }
}

/** Quem (entre `leadIds`) já recebeu a frase. */
export async function hasHolidayGreeting(
  tenantId: string, holidayKey: string, year: number, leadIds: string[],
): Promise<Set<string>> {
  if (leadIds.length === 0) return new Set();
  const keys = new Map(leadIds.map((id) => [holidayGreetingKey(tenantId, holidayKey, year, id), id]));
  const rows = await prisma.reportEvent.findMany({
    where: { tenantId, kind: HOLIDAY_GREETING_KIND, dedupKey: { in: [...keys.keys()] } },
    select: { dedupKey: true },
  });
  return new Set(rows.flatMap((r) => { const id = keys.get(r.dedupKey); return id ? [id] : []; }));
}

/** O teste está ligado na conta quando há disparo ativo do Ano Novo; vale de 28/12 até ele sair. */
export async function activeHolidaySeason(
  tenantId: string, now = new Date(),
): Promise<{ holiday: Holiday; year: number; endsAt: Date } | null> {
  const holiday = findHoliday("ano-novo");
  if (!holiday) return null;
  const { year } = nextHolidayDate(holiday, now);
  const campaign = await prisma.broadcastCampaign.findFirst({
    where: {
      tenantId, status: { not: "cancelled" }, scheduledAt: { not: null },
      id: { startsWith: holidayCampaignPrefix(tenantId, holiday, year) },
    },
    orderBy: { scheduledAt: "desc" },
    select: { scheduledAt: true },
  });
  const endsAt = campaign?.scheduledAt;
  if (!endsAt || !inHolidaySeason(now, endsAt)) return null;
  return { holiday, year, endsAt };
}
