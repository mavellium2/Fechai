import Link from "next/link";
import { Card } from "@/components/ui/card";
import { dateTimeLabel } from "@/lib/format";
import { crmBoardHref, type CrmSearchParams } from "@/modules/crm/board-filters";
import { CRM_REMINDER_LIMIT, type listCrmReminders } from "@/modules/crm/lead-detail";

export function CrmReminders({ reminders, params }: { reminders: Awaited<ReturnType<typeof listCrmReminders>>; params: CrmSearchParams }) {
  if (!reminders.length) return null;
  return (
    <Card className="space-y-2 p-3">
      <h2 className="font-display text-sm font-semibold">Tarefas para hoje e vencidas</h2>
      <ul className="space-y-1 text-sm">
        {reminders.slice(0, CRM_REMINDER_LIMIT).map(({ id, text, dueAt, lead }) => (
          <li key={id} className="[overflow-wrap:anywhere]">
            <Link className="text-ink hover:underline panel:text-white" prefetch={false} href={crmBoardHref(params, { lead: lead.id, antes: null })}>
              {text} <span className="text-neutral panel:text-white/55">· {lead.name?.trim() || "Contato sem nome"} · <time dateTime={dueAt.toISOString()}>{dateTimeLabel(dueAt)}</time></span>
            </Link>
          </li>
        ))}
      </ul>
      {reminders.length > CRM_REMINDER_LIMIT && <p className="text-xs text-neutral panel:text-white/55">Mostrando as {CRM_REMINDER_LIMIT} tarefas com os prazos mais próximos.</p>}
    </Card>
  );
}
