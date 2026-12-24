import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { logProtectedFailure } from "@/lib/protected-log";
import { formatInZone } from "@/lib/time";
import { requireBroadcastAccess } from "@/modules/broadcasts/access";
import { getBroadcastConnection } from "@/modules/broadcasts/connection";
import { holidayCampaigns } from "@/modules/broadcasts/holiday-greetings";
import { cleanSignature, HOLIDAY_TIMEZONE, HOLIDAYS, holidaySendChoice, nextHolidayDate, SIGNATURE_LIMIT } from "@/modules/broadcasts/holidays";
import type { ManagedTemplate } from "@/modules/whatsapp/template-draft";
import { ConnectMetaCard } from "../ConnectMetaCard";
import { DisparosNav } from "../DisparosNav";
import { HolidayCard } from "./HolidayCard";

export const metadata: Metadata = { title: "Datas comemorativas" };

export default async function DatasPage() {
  const tenantId = await requireBroadcastAccess();
  const [connection, tenant] = await Promise.all([
    getBroadcastConnection(tenantId),
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
  ]);
  if (!connection)
    return (
      <>
        <DisparosNav />
        <ConnectMetaCard />
      </>
    );
  let templates: ManagedTemplate[] = [];
  try {
    templates = await connection.provider.listManagedTemplates();
  } catch {
    logProtectedFailure("[datas] falha ao consultar modelos da Meta");
  }
  const now = new Date();
  const cards = await Promise.all(
    HOLIDAYS.map(async (holiday) => {
      const { year, startsAt } = nextHolidayDate(holiday, now);
      const { active } = await holidayCampaigns(tenantId, holiday, now);
      return {
        holiday,
        year,
        startsAt,
        active,
        templateStatus: templates.find((t) => t.id === active[0]?.templateId)?.status ?? null,
      };
    }),
  );
  cards.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  return (
    <>
      <DisparosNav />
      <p className="text-sm text-white/65">
        Ative uma data e o fechai cria a mensagem, pede a aprovação da Meta e envia sozinho no dia.
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        {cards.map(({ holiday, year, startsAt, active, templateStatus }) => {
          const choice = holidaySendChoice(holiday);
          return (
          <HolidayCard
            key={holiday.key}
            holidayKey={holiday.key}
            when={formatInZone(startsAt, HOLIDAY_TIMEZONE)}
            active={active}
            templateStatus={templateStatus}
            defaultSignature={cleanSignature(tenant?.name).slice(0, SIGNATURE_LIMIT)}
            sendOptions={
              choice
                ? {
                    monthKey: `${year - 1}-${String(choice.month).padStart(2, "0")}`,
                    month: choice.month,
                    days: [...choice.days],
                    defaultDay: choice.defaultDay,
                    defaultTime: choice.defaultTime,
                  }
                : null
            }
          />
          );
        })}
      </div>
    </>
  );
}
