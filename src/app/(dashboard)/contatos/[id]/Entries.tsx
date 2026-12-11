import { Bot, CalendarDays, CircleDollarSign, MessageSquare, StickyNote, UserRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { dateLabel, displayName, timeLabel } from "@/lib/format";
import { HISTORY_TOPICS, inTopic, type HistoryEntry } from "@/modules/contacts/history";
import { cn } from "@/lib/utils";
import { RemoveNote } from "./Notes";

const LOOKS = {
  conversas: { icon: MessageSquare, tone: "bg-iris/20 text-iris panel:text-white" },
  consultas: { icon: CalendarDays, tone: "bg-success/20 text-success" },
  oportunidades: { icon: CircleDollarSign, tone: "bg-signal/20 text-signal-ink panel:text-signal" },
  anotacoes: { icon: StickyNote, tone: "bg-warn/20 text-warn" },
  agente: { icon: Bot, tone: "bg-iris/20 text-iris panel:text-white" },
};

export function Entries({ entries, leadId, canRemove }: { entries: HistoryEntry[]; leadId: string; canRemove: boolean }) {
  return (
    <ol className="divide-y divide-white/10">
      {entries.map((entry) => {
        const topic = HISTORY_TOPICS.find(({ value }) => inTopic(entry, value));
        const look = topic ? LOOKS[topic.value] : { icon: UserRound, tone: "bg-white/10 text-white/70" };
        return (
          <li key={entry.id} className="flex items-start gap-3 py-3">
            <span aria-hidden className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full", look.tone)}><look.icon size={16} /></span>
            <div className="min-w-0 flex-1">
              <p className="whitespace-pre-line break-words text-sm text-white">{entry.title}</p>
              <p className="text-xs text-white/55">
                <time dateTime={entry.at.toISOString()}>{dateLabel(entry.at)}, {timeLabel(entry.at)}</time>
                {entry.author && ` · ${entry.author}`}
              </p>
              {entry.details && entry.details !== entry.author && <p className="mt-0.5 break-words text-xs text-white/70">{entry.details}</p>}
              <p className="mt-1 flex flex-wrap gap-1">
                {topic && <Badge tone="neutral">{topic.label}</Badge>}
                {entry.patient && <Badge tone="neutral">{displayName(entry.patient)}</Badge>}
              </p>
            </div>
            {canRemove && entry.noteId && <RemoveNote leadId={leadId} noteId={entry.noteId} />}
          </li>
        );
      })}
    </ol>
  );
}
