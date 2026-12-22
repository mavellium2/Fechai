import Link from "next/link";
import { Clock, UsersRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { describeSchedule, type ScheduleConfig } from "@/modules/scheduling/config";
import { leadStatusLabel } from "../conversas/leadStatus";
import { CalendarSyncStatus, type CalendarSyncItem } from "./CalendarSyncStatus";

/** Quantos contatos mostrar no painel lateral — o resto fica em /contatos. */
const SIDEBAR_CONTACTS = 6;

type RecentContact = { id: string; name: string | null; phone: string; status: string };

function RecentContacts({ contacts }: { contacts: RecentContact[] }) {
  return (
    <Card className="p-4">
      <div className="mb-2.5 flex items-center justify-between gap-3">
        <h2 className="font-display text-sm font-semibold text-white">Contatos recentes</h2>
        <Link
          href="/contatos"
          className="shrink-0 font-mono text-micro uppercase tracking-wide text-iris underline underline-offset-4 hover:text-white"
        >
          Ver todos
        </Link>
      </div>

      {contacts.length === 0 ? (
        <EmptyState
          icon={UsersRound}
          title="Nenhum contato ainda"
          description="Quando alguém falar com seu agente, aparece aqui."
          className="py-4"
        />
      ) : (
        <ul className="-mx-2 space-y-0.5">
          {contacts.slice(0, SIDEBAR_CONTACTS).map((c) => {
            const status = leadStatusLabel(c.status);
            return (
              <li key={c.id}>
                <Link
                  href={`/contatos?q=${encodeURIComponent(c.phone)}`}
                  className="flex items-center justify-between gap-2 rounded-control px-2 py-1.5 transition-colors hover:bg-white/5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-iris"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-xs text-white/85">
                      {c.name || c.phone}
                    </span>
                    {c.name && (
                      <span className="block truncate font-mono text-[10px] text-white/45">
                        {c.phone}
                      </span>
                    )}
                  </span>
                  <Badge tone={status.tone} className="shrink-0 text-[10px] px-1.5 py-0">
                    {status.label}
                  </Badge>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/** Linha de apoio: horário de atendimento, sincronização e contatos em 3 colunas. */
export function AgendaSupport({ config, agentId, syncItems, contacts }: {
  config: ScheduleConfig;
  agentId: string | null;
  syncItems: CalendarSyncItem[];
  contacts: RecentContact[];
}) {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <Card className="p-4">
        <h2 className="font-display text-sm font-semibold text-white">
          Horário de atendimento
        </h2>
        <p className="mt-2 flex items-start gap-2 text-xs text-white/65">
          <Clock size={14} aria-hidden className="mt-0.5 shrink-0 text-white/40" />
          {describeSchedule(config)}
        </p>
        <p className="mt-1.5 font-mono text-micro text-white/45">Fuso: {config.timezone}</p>
        {agentId && (
          <Link
            href={`/agentes/${agentId}`}
            className="mt-2.5 inline-block font-mono text-micro uppercase tracking-[0.15em] text-signal underline underline-offset-4 hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-iris"
          >
            Mudar em Ações do agente →
          </Link>
        )}
      </Card>

      <CalendarSyncStatus items={syncItems} />

      <RecentContacts contacts={contacts} />
    </div>
  );
}
