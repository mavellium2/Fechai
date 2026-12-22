import { prisma } from "@/lib/prisma";
import { attendanceOf } from "@/modules/scheduling/dimensions";
import { appointmentWhereForUnits, type UnitScope } from "@/modules/units/units";
import { noShowReasons } from "@/modules/crm/no-show-config";
import type { ReportRange } from "./service";

export async function noShowReport(tenantId: string, range: ReportRange, units?: UnitScope | null) {
  const scope = units ? appointmentWhereForUnits(units) : {};
  const missed = await prisma.appointment.findMany({
    where: { tenantId, status: "scheduled", attendance: "no_show",
      startsAt: { gte: range.from ?? undefined, lte: range.to }, AND: [scope],
      OR: [{ leadId: null }, { lead: { tenantId, isTest: false } }] },
    select: { id: true, noShowReason: true },
  });
  if (!missed.length) return null;
  const ids = missed.map(a => a.id);
  const [rebookings, sends] = await Promise.all([
    prisma.appointment.findMany({
      where: { tenantId, AND: [scope], recoveredFromId: { in: ids }, status: { in: ["scheduled", "done"] },
        lead: { tenantId, isTest: false } },
      select: { recoveredFromId: true, attendance: true, status: true },
    }),
    prisma.reminderDispatch.findMany({
      where: { tenantId, sourceKey: { in: ids.map(id => "no-show:" + id) }, state: "sent",
        OR: [{ deliveryStatus: null }, { deliveryStatus: { not: "failed" } }] },
      select: { sourceKey: true, acceptedAt: true, conversationId: true },
    }),
  ]);
  const replies = sends.length ? await prisma.$queryRaw<{ count: number }[]>`
    WITH contacts AS (
      SELECT d."sourceKey", d."conversationId", d."acceptedAt",
        LEAD(d."acceptedAt") OVER (PARTITION BY d."conversationId" ORDER BY d."acceptedAt", d.id) AS next
      FROM "ReminderDispatch" d
      JOIN "Conversation" c ON c.id = d."conversationId" AND c."tenantId" = ${tenantId} AND NOT c."isTest"
      WHERE d."tenantId" = ${tenantId} AND d."sourceKey" LIKE 'no-show:%'
        AND d.state = 'sent' AND d."deliveryStatus" IS DISTINCT FROM 'failed'
    )
    SELECT COUNT(*)::int AS count FROM contacts c
    WHERE c."sourceKey" = ANY(${sends.map(s => s.sourceKey)}::text[])
      AND EXISTS (SELECT 1 FROM "Message" m
        WHERE m."conversationId" = c."conversationId" AND m.role = 'user' AND m."recoveredAt" IS NULL
          AND m."createdAt" > c."acceptedAt" AND m."createdAt" <= c."acceptedAt" + INTERVAL '7 days'
          AND (c.next IS NULL OR m."createdAt" < c.next))
  ` : [];
  const replied = replies[0]?.count ?? 0;
  const booked = new Set(rebookings.map(a => a.recoveredFromId)).size;
  const attended = new Set(rebookings.filter(a => attendanceOf(a) === "attended").map(a => a.recoveredFromId)).size;
  const reasons = [...noShowReasons, "Não informado"].map(label => ({
    key: label, label, value: missed.filter(a => (a.noShowReason ?? "Não informado") === label).length,
  })).filter(p => p.value).sort((a,b) => b.value - a.value);
  return { missed: missed.length, sent: sends.length, replied, booked, attended, reasons };
}
