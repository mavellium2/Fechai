import Link from "next/link";
import { EmptyState } from "@/components/ui/empty-state";
import { displayName } from "@/lib/format";
import { HISTORY_TOPICS, inTopic, type HistoryEntry, type HistoryTopic } from "@/modules/contacts/history";
import { nameKey } from "@/modules/contacts/patients";
import type { ContactProfile } from "@/modules/contacts/profile";
import { dayKeyInZone } from "@/modules/scheduling/time";
import { CRM_TIME_ZONE } from "@/modules/crm/board-filters";
import { cn } from "@/lib/utils";
import { Entries } from "./Entries";
import { NoteForm } from "./Notes";
import { Block } from "./parts";

const PAGE = 30;
const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: CRM_TIME_ZONE });

/** Hoje, esta semana (últimos 7 dias) e depois por mês; o que está marcado vem antes. */
function periodOf(at: Date, now: Date) {
  const day = dayKeyInZone(at, CRM_TIME_ZONE);
  const today = dayKeyInZone(now, CRM_TIME_ZONE);
  if (day === today) return "Hoje";
  if (day > today) return "Marcado para depois";
  if (day > dayKeyInZone(new Date(now.getTime() - 7 * 86_400_000), CRM_TIME_ZONE)) return "Esta semana";
  const month = monthLabel.format(at);
  return month[0].toUpperCase() + month.slice(1);
}

export function HistoryTab({ contact, canAttend, base, topic, patient, limit, now }: {
  contact: ContactProfile; canAttend: boolean; base: string; topic?: HistoryTopic; patient?: string; limit: number; now: Date;
}) {
  const chosen = contact.patients.find((item) => item.key === patient);
  const ofPatient = chosen
    ? contact.history.filter((entry) => entry.patient && nameKey(entry.patient) === nameKey(chosen.name))
    : contact.history;
  const entries = topic ? ofPatient.filter((entry) => inTopic(entry, topic)) : ofPatient;
  const shown = entries.slice(0, limit);
  const groups = new Map<string, HistoryEntry[]>();
  for (const entry of shown) {
    const period = periodOf(entry.at, now);
    groups.set(period, [...(groups.get(period) ?? []), entry]);
  }
  const href = (next: { tipo?: string; paciente?: string; ate?: number }) => {
    const query = new URLSearchParams({ aba: "historico" });
    for (const [key, value] of Object.entries({ tipo: topic, paciente: chosen?.key, ...next })) if (value) query.set(key, String(value));
    return `${base}?${query}`;
  };

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <Block title="Filtros">
        <Filter label="Tipo" active={topic ?? ""} options={[{ key: "", label: "Tudo", count: ofPatient.length },
          ...HISTORY_TOPICS.map(({ value, label }) => ({ key: value, label, count: ofPatient.filter((entry) => inTopic(entry, value)).length }))]}
          href={(key) => href({ tipo: key })} />
        {contact.patients.length > 1 && (
          <div className="mt-4">
            <Filter label="Paciente" active={chosen?.key ?? ""} options={[{ key: "", label: "Todos" },
              ...contact.patients.map((item) => ({ key: item.key, label: displayName(item.name) }))]} href={(key) => href({ paciente: key })} />
            {chosen && <p className="mt-2 text-xs text-white/55">Conversas e oportunidades são do número, não de um paciente.</p>}
          </div>
        )}
      </Block>

      <Block title="Histórico">
        <div className="space-y-4">
          {canAttend && <NoteForm leadId={contact.lead.id} patients={contact.patients.length > 1 ? contact.patients.map((item) => item.name) : []} />}
          {contact.truncated && <p className="text-xs text-white/55">Mostrando só os registros mais recentes de cada fonte.</p>}
          {entries.length === 0
            ? <EmptyState title="Nada com esses filtros" description="Troque o tipo ou o paciente para ver outros acontecimentos." className="py-8" />
            : [...groups].map(([period, list]) => (
              <section key={period} aria-label={period}>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-white/55">{period}</h3>
                <Entries entries={list} leadId={contact.lead.id} canRemove={canAttend} />
              </section>
            ))}
          {entries.length > shown.length && (
            <Link href={href({ ate: limit + PAGE })} scroll={false} className="flex min-h-11 items-center justify-center text-sm font-medium text-signal-ink hover:underline panel:text-signal">
              Mostrar mais ({entries.length - shown.length})
            </Link>
          )}
        </div>
      </Block>
    </div>
  );
}

function Filter({ label, active, options, href }: {
  label: string; active: string; options: { key: string; label: string; count?: number }[]; href: (key: string) => string;
}) {
  return (
    <nav aria-label={`Filtrar por ${label.toLowerCase()}`}>
      <p className="mb-1 text-xs text-white/55">{label}</p>
      <ul className="flex flex-wrap gap-1 lg:flex-col">
        {options.map((option) => (
          <li key={option.key}>
            <Link href={href(option.key)} scroll={false} aria-current={option.key === active ? "page" : undefined}
              className={cn("flex min-h-11 items-center justify-between gap-3 rounded-control border px-3 text-sm",
                option.key === active ? "border-signal-ink bg-signal/10 text-signal-ink panel:border-signal panel:text-signal" : "border-transparent text-white hover:bg-signal/10")}>
              <span className="min-w-0 break-words">{option.label}</span>
              {option.count !== undefined && <span className="tabular-nums text-white/55">{option.count}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export const HISTORY_PAGE = PAGE;
