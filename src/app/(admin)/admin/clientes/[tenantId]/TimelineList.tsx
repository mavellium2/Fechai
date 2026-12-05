import { calendarDateLabel } from "@/lib/calendar-date";
import { Badge } from "@/components/ui/badge";
import { kindLabel, type TimelineItem } from "@/modules/client-profile/timeline";

/** Os registros em ordem, do mais recente para o mais antigo. Serve à tela e ao resumo do Perfil. */
export function TimelineList({ items, names, actions }: { items: TimelineItem[]; names: Record<string, string>; actions?: (item: TimelineItem) => React.ReactNode }) {
  return (
    <ol className="space-y-0">
      {items.map((item) => {
        const people = item.participantKeys.flatMap((key) => names[key] ?? []);
        return (
          <li key={item.id} className="relative border-l border-white/15 pb-5 pl-5 last:pb-0">
            <span aria-hidden className={`absolute -left-[5px] top-1.5 h-2.5 w-2.5 rounded-full ${item.open ? "bg-warn" : item.automatic ? "bg-white/40" : "bg-iris"}`} />
            <p className="flex flex-wrap items-center gap-2 text-xs text-white/55">
              <span>{calendarDateLabel(item.occurredOn)}</span>
              <Badge>{kindLabel(item.kind)}</Badge>
              {item.open !== null && <Badge tone={item.open ? "warn" : "success"}>{item.open ? "Em aberto" : "Resolvido"}</Badge>}
              {item.automatic && <span>registrado pelo sistema</span>}
            </p>
            <div className="mt-1 flex flex-wrap items-start justify-between gap-3">
              <p className="min-w-0 break-words text-sm font-medium text-white">{item.title}</p>
              {actions?.(item)}
            </div>
            {item.details && <p className="mt-1 whitespace-pre-line break-words text-sm text-white/80">{item.details}</p>}
            {item.nextSteps && <p className="mt-2 whitespace-pre-line break-words text-sm text-white/80"><span className="text-white/55">Próximos passos: </span>{item.nextSteps}</p>}
            {item.resolution && <p className="mt-2 whitespace-pre-line break-words text-sm text-white/80"><span className="text-white/55">Como resolveu: </span>{item.resolution}</p>}
            {(people.length > 0 || item.author) && (
              <p className="mt-2 text-xs text-white/55">
                {[people.length ? `Da clínica: ${people.join(", ")}` : null, item.author ? `por ${item.author}` : null].filter(Boolean).join(" · ")}
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}
