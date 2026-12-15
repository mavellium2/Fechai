import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ATTRIBUTION_DAYS } from "@/modules/broadcasts/outcomes";
import { BIRTHDAY_REMINDER_SOURCE_PREFIX } from "@/modules/scheduling/reminder-dispatch";

type Counts = { sent: number; replied: number; booked: number; attended: number };
export type BirthdayResults = Counts & { returnCents: number | null; days: number };

/** Uma linha por felicitação. A próxima felicitação encerra a atribuição da anterior.
 * Os dois LIMITs evitam multiplicar o retorno por mensagens ou consultas adicionais. */
export async function birthdayResults(
  tenantId: string, from: Date | null, toExcl: Date, valuePerLeadCents: number | null,
): Promise<BirthdayResults> {
  const [counts] = await prisma.$queryRaw<Counts[]>`
    WITH sends AS (
      SELECT c.id, c."leadId", d."acceptedAt" AS sent,
             LEAD(d."acceptedAt", 1, ${toExcl}::timestamp)
               OVER (PARTITION BY c.id ORDER BY d."acceptedAt", d.id) AS cutoff
      FROM "ReminderDispatch" d
      JOIN "Conversation" c ON c.id = d."conversationId" AND c."tenantId" = ${tenantId} AND NOT c."isTest"
      JOIN "Lead" l ON l.id = c."leadId" AND l."tenantId" = ${tenantId} AND NOT l."isTest"
      WHERE d."tenantId" = ${tenantId} AND d.state = 'sent'
        AND d."sourceKey" LIKE ${BIRTHDAY_REMINDER_SOURCE_PREFIX + "%"}
        AND d."deliveryStatus" IS DISTINCT FROM 'failed'
        AND d."acceptedAt" < ${toExcl}
        ${from ? Prisma.sql`AND d."acceptedAt" >= ${from}` : Prisma.empty}
    )
    SELECT COUNT(*)::int AS sent, COUNT(reply.at)::int AS replied, COUNT(booking.id)::int AS booked,
           (COUNT(*) FILTER (WHERE booking."startsAt" >= s.sent AND booking."startsAt" < ${toExcl}
             AND (booking.attendance = 'attended' OR booking.status = 'done')))::int AS attended
    FROM sends s
    LEFT JOIN LATERAL (
      SELECT m."createdAt" AS at FROM "Message" m
      WHERE m."conversationId" = s.id AND m.role = 'user' AND m."recoveredAt" IS NULL
        AND m."createdAt" > s.sent AND m."createdAt" < s.cutoff
        AND m."createdAt" <= s.sent + ${ATTRIBUTION_DAYS} * INTERVAL '1 day'
      ORDER BY m."createdAt" LIMIT 1
    ) reply ON true
    LEFT JOIN LATERAL (
      SELECT a.id, a."startsAt", a.attendance, a.status FROM "Appointment" a
      WHERE a."tenantId" = ${tenantId} AND a."leadId" = s."leadId"
        AND a.status IN ('scheduled', 'done')
        AND a."createdAt" >= reply.at AND a."createdAt" < s.cutoff
        AND a."createdAt" <= s.sent + ${ATTRIBUTION_DAYS} * INTERVAL '1 day'
      ORDER BY a."createdAt", a.id LIMIT 1
    ) booking ON true
  `;
  return {
    ...counts, days: ATTRIBUTION_DAYS,
    returnCents: valuePerLeadCents === null ? null : counts.booked * valuePerLeadCents,
  };
}
