import { calendarDateLabel } from "@/lib/calendar-date";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { dateLabel, formatBRL, relativeTime } from "@/lib/format";
import { USAGE_PERIODS, type FechaiUsage, type UsagePeriod } from "@/modules/product-usage/service";
import { summarize, WEEKDAY_NAMES } from "@/modules/product-usage/summary";
import { durationLabel, todayInBrazil } from "@/modules/client-profile/profile-view";
import { cn } from "@/lib/utils";
import { Block, Info } from "./profile-parts";

const when = (weekday: number | null, hour: number | null) =>
  weekday === null || hour === null ? "—" : `${WEEKDAY_NAMES[weekday]}, perto das ${hour}h`;

/** Como o cliente está no Fechai: conta, resultados e quem usa o quê, quando. */
export function UsageView({ data, period, person, href }: { data: FechaiUsage; period: UsagePeriod; person: string | null; href: (period: string, person?: string) => string }) {
  const { account, results, attention, people } = data;
  const chosen = people.find((item) => item.id === person);
  const usage = chosen ? summarize(data.events.filter((event) => event.userId === chosen.id)) : data.usage;
  const { kpis } = results;
  const tiles = [
    { label: "Leads novos", value: kpis.leads, previous: kpis.prev?.leads },
    { label: "Contatos atendidos", value: kpis.attendedContacts, previous: kpis.prev?.attendedContacts },
    { label: "Agendamentos", value: kpis.scheduled, previous: kpis.prev?.scheduled },
    { label: "Mensagens recebidas", value: kpis.inbound, previous: kpis.prev?.inbound },
    { label: "Resolvido só pela IA", value: `${Math.round(results.autonomyRate.current * 100)}%`, previous: results.autonomyRate.previous === null ? undefined : `${Math.round(results.autonomyRate.previous * 100)}%` },
    { label: "Compareceram", value: results.attended, detail: `${results.noShow} faltaram` },
  ];

  return (
    <div className="min-w-0 space-y-4">
      <nav aria-label="Período" className="flex flex-wrap gap-2">
        {USAGE_PERIODS.map((item) => <Chip key={item.value} href={href(item.value, chosen?.id)} active={item.value === period}>{item.label}</Chip>)}
      </nav>

      {attention.length > 0 && (
        <Block title="Pontos de atenção">
          <ul className="space-y-2">
            {attention.map((point) => <li key={point} className="flex items-start gap-2 text-sm text-white/90"><AlertTriangle size={16} aria-hidden className="mt-0.5 shrink-0 text-warn" />{point}</li>)}
          </ul>
        </Block>
      )}

      <Block title="A conta">
        <dl className="grid gap-4 text-sm sm:grid-cols-2 xl:grid-cols-4">
          <Info label="Entrou no Fechai">{dateLabel(account.since)} · {durationLabel(todayInBrazil(account.since), todayInBrazil())}</Info>
          <Info label="Plano">{account.planName} · {account.priceCents ? `${formatBRL(account.priceCents)}/mês` : "sem cobrança"}{account.nextPrice && `, ${formatBRL(account.nextPrice.priceCents)} a partir de ${calendarDateLabel(account.nextPrice.startsOn)}`}</Info>
          <Info label="Situação">
            <Badge tone={account.status === "suspended" ? "danger" : "success"}>{account.status === "suspended" ? "Suspenso" : "Ativo"}</Badge>
            {account.trialEndsAt && <span className="ml-2">teste até {dateLabel(account.trialEndsAt)}</span>}
          </Info>
          <Info label="Respostas da IA no mês">{account.messagesUsed.toLocaleString("pt-BR")} de {account.messagesLimit.toLocaleString("pt-BR")}</Info>
          <Info label="WhatsApp">{account.whatsappConnected ? "Conectado" : "Desconectado"}</Info>
          <Info label="Pessoas com login">{account.logins}</Info>
          <Info label="Último acesso da equipe">{account.lastSeenAt ? relativeTime(account.lastSeenAt) : "Nunca"}</Info>
        </dl>
      </Block>

      <Block title="Resultados">
        <dl className="grid grid-cols-2 gap-4 xl:grid-cols-3">
          {tiles.map((tile) => (
            <div key={tile.label}>
              <dt className="text-xs text-white/55">{tile.label}</dt>
              <dd className="font-display mt-1 text-2xl font-semibold text-white">{tile.value}</dd>
              <dd className="text-xs text-white/55">{tile.detail ?? (tile.previous === undefined ? "sem período anterior" : `antes: ${tile.previous}`)}</dd>
            </div>
          ))}
        </dl>
      </Block>

      <Block title="Quem mais usa">
        {people.length ? (
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Uso por pessoa (rolagem horizontal)">
            <table className="w-full min-w-[40rem] text-left text-sm">
              <caption className="sr-only">Uso do Fechai por pessoa no período</caption>
              <thead>
                <tr className="border-b border-white/10 text-xs text-white/55">
                  {["Pessoa", "Usos", "Dias com uso", "Quando costuma usar", "O que mais usa", "Último acesso"].map((label) => <th key={label} scope="col" className="pb-2 pr-4 font-medium">{label}</th>)}
                </tr>
              </thead>
              <tbody>
                {people.map((item) => (
                  <tr key={item.id} className="border-t border-white/10 align-top first:border-t-0">
                    <th scope="row" className="py-3 pr-4 font-medium"><Link href={href(period, item.id)} className="text-white underline-offset-2 hover:underline">{item.name}</Link></th>
                    <td className="py-3 pr-4 text-white/90">{item.total}</td>
                    <td className="py-3 pr-4 text-white/70">{item.activeDays}</td>
                    <td className="py-3 pr-4 text-white/70">{when(item.peakWeekday, item.peakHour)}</td>
                    <td className="py-3 pr-4 text-white/70">{item.favorite ?? "—"}</td>
                    <td className="py-3 text-white/70">{item.lastSeenAt ? relativeTime(item.lastSeenAt) : "Nunca"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="text-sm text-white/60">Ninguém da clínica tem login ativo, então não há uso para mostrar.</p>}
      </Block>

      <Block title="Dias e horários de uso">
        {people.length > 1 && (
          <nav aria-label="Pessoa" className="mb-4 flex flex-wrap gap-2">
            <Chip href={href(period)} active={!chosen}>Toda a equipe</Chip>
            {people.map((item) => <Chip key={item.id} href={href(period, item.id)} active={item.id === chosen?.id}>{item.name}</Chip>)}
          </nav>
        )}
        {usage.total ? <><p className="mb-3 text-sm text-white/90">Mais usado: {when(usage.peakWeekday, usage.peakHour)} (horário de Brasília).</p><Heat grid={usage.heat} /></>
          : <p className="text-sm text-white/60">Sem uso registrado no período.</p>}
      </Block>

      <div className="grid gap-4 xl:grid-cols-2">
        <Block title="Telas mais abertas">
          <Bars rows={usage.areas} empty="Ainda sem visitas registradas. A contagem de telas começa a partir desta versão." />
        </Block>
        <Block title="O que mais fazem">
          <Bars rows={usage.actions.slice(0, 8)} empty="Nenhuma ação registrada no período." />
        </Block>
      </div>

      <p className="text-xs text-white/55">
        Usos somam telas abertas e ações feitas no painel. Mensagens pelo celular e acessos do suporte não entram.
        {data.trackedSince && ` Telas contadas desde ${dateLabel(data.trackedSince)}.`}
        {data.truncated && " O período tem registros demais: só os mais recentes entraram."}
      </p>
    </div>
  );
}

function Chip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link href={href} scroll={false} aria-current={active ? "true" : undefined}
      className={cn("rounded-full border px-3 py-1 text-sm transition-colors", active ? "border-iris bg-iris text-paper" : "border-white/15 text-white/70 hover:bg-white/10")}>
      {children}
    </Link>
  );
}

/** Magnitude num tom só: quanto mais forte, mais uso. O número fica no título e no texto para leitor de tela. */
function Heat({ grid }: { grid: number[][] }) {
  const max = Math.max(1, ...grid.flat());
  const order = [1, 2, 3, 4, 5, 6, 0];
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Uso por dia e hora (rolagem horizontal)">
      <table className="w-full min-w-[34rem] table-fixed border-separate border-spacing-0.5">
        <caption className="sr-only">Quantidade de usos por dia da semana e hora</caption>
        <thead>
          <tr>
            <th className="w-16"><span className="sr-only">Dia</span></th>
            {Array.from({ length: 24 }, (_, hour) => <th key={hour} scope="col" className="text-left text-[10px] font-normal text-white/55">{hour % 3 === 0 ? `${hour}h` : <span className="sr-only">{hour}h</span>}</th>)}
          </tr>
        </thead>
        <tbody>
          {order.map((day) => (
            <tr key={day}>
              <th scope="row" className="pr-2 text-left text-xs font-normal text-white/70">{WEEKDAY_NAMES[day]!.slice(0, 3)}</th>
              {grid[day]!.map((count, hour) => (
                <td key={hour} title={`${WEEKDAY_NAMES[day]}, ${hour}h: ${count} ${count === 1 ? "uso" : "usos"}`} className="relative h-6 overflow-hidden rounded-sm bg-white/5">
                  {count > 0 && <span aria-hidden className="absolute inset-0 bg-iris" style={{ opacity: 0.25 + 0.75 * (count / max) }} />}
                  <span className="sr-only">{count}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Bars({ rows, empty }: { rows: { label: string; count: number }[]; empty: string }) {
  if (!rows.length) return <p className="text-sm text-white/60">{empty}</p>;
  return (
    <ul className="space-y-3">
      {rows.map((row) => (
        <li key={row.label} className="text-sm">
          <p className="flex justify-between gap-3 text-white/90"><span className="min-w-0 break-words">{row.label}</span><span className="text-white/70">{row.count}</span></p>
          <span aria-hidden className="mt-1 block h-2 rounded-r bg-iris" style={{ width: `${Math.max(2, (row.count / rows[0]!.count) * 100)}%` }} />
        </li>
      ))}
    </ul>
  );
}
