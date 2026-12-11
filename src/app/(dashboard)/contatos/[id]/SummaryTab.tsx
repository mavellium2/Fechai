import Link from "next/link";
import { dateLabel, dateTimeLabel, displayName, formatBRL } from "@/lib/format";
import { ageOn } from "@/lib/calendar-date";
import { AWAY_AFTER_DAYS } from "@/modules/contacts/overview";
import { PATIENT_RELATIONS, type PatientCard } from "@/modules/contacts/patients";
import type { ContactProfile } from "@/modules/contacts/profile";
import type { listFunnels } from "@/modules/opportunities/board";
import { channelLabel } from "@/modules/contacts/next-contact";
import { dayKeyInZone, timeInZone } from "@/modules/scheduling/time";
import { CRM_TIME_ZONE } from "@/modules/crm/board-filters";
import { Entries } from "./Entries";
import { NextContact, type NextContactTask } from "./NextContact";
import { Opportunities } from "./Opportunities";
import { Block, textLink } from "./parts";

/** O que precisa ser feito agora. */
export function SummaryTab({ contact, base, users, funnels, interests, showCrm, canOperate, name, startOpen, now }: {
  contact: ContactProfile; base: string; users: { id: string; name: string }[];
  funnels: Awaited<ReturnType<typeof listFunnels>>; interests: { value: string; label: string }[];
  showCrm: boolean; canOperate: boolean; name: string; startOpen: boolean; now: Date;
}) {
  const { lead } = contact;
  const tasks: NextContactTask[] = contact.tasks.map((task) => ({
    id: task.id, text: task.text, channel: task.channel, assignedUserId: task.assignedUserId ?? "",
    dueAt: `${dayKeyInZone(task.dueAt, CRM_TIME_ZONE)}T${timeInZone(task.dueAt, CRM_TIME_ZONE)}`,
    when: dateTimeLabel(task.dueAt), overdue: task.dueAt < now,
    channelName: channelLabel(task.channel), assignee: task.assignee, createdBy: task.createdBy, opportunity: task.opportunity?.title ?? null,
  }));
  const open = contact.opportunities.filter(({ stage }) => stage.outcome === "open");
  // Só o que já aconteceu; a entrada como contato é ruído quando há mais história.
  const past = contact.history.filter((entry) => entry.at <= now);
  const events = past.filter((entry) => entry.kind !== "contato");
  const recent = (events.length ? events : past).slice(0, 5);
  const stopped = Boolean(lead.optOutAt) || lead.conversation?.followUpReason === "stop";

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="min-w-0 space-y-4">
        {showCrm && (
          <div id="proximo-contato">
            <Block title="Próximo passo">
              <NextContact leadId={lead.id} tasks={tasks} users={users} canOperate={canOperate} optedOut={stopped} startOpen={startOpen} />
            </Block>
          </div>
        )}
        <Block title="Resumo da conversa">
          {lead.conversation?.summary ? (
            <>
              <p className="whitespace-pre-line text-sm leading-relaxed text-white/80">{lead.conversation.summary}</p>
              {lead.conversation.summaryAt && <p className="mt-2 text-xs text-white/55">Resumo por IA, atualizado em {dateTimeLabel(lead.conversation.summaryAt)}</p>}
            </>
          ) : <p className="text-sm text-white/60">Ainda sem resumo. Ele é gerado a partir da conversa no WhatsApp.</p>}
        </Block>
        <Block title="Pacientes deste número" action={<Link href={`${base}?aba=dados#pacientes`} className={textLink}>Ver cadastros</Link>}>
          {contact.patients.length === 0
            ? <p className="text-sm text-white/60">Nenhum paciente neste número ainda. Ele aparece quando houver consulta ou orçamento.</p>
            : <ul className="grid gap-3 sm:grid-cols-2">{contact.patients.map((patient) => <Card key={patient.key} patient={patient} now={now} />)}</ul>}
        </Block>
      </div>

      <div className="min-w-0 space-y-4">
        {contact.funnels && (
          <Block title="Oportunidades abertas" action={contact.opportunities.length > 0
            && <Link href={`${base}?aba=historico&tipo=oportunidades`} className={textLink}>Ver todas ({contact.opportunities.length})</Link>}>
            <Opportunities contact={{ leadId: lead.id, name }} opportunities={open} funnels={funnels} interests={interests} users={users}
              canOperate={canOperate} empty="Nenhuma oportunidade aberta." now={now.getTime()} />
          </Block>
        )}
        <Block title="Últimos acontecimentos" action={<Link href={`${base}?aba=historico`} className={textLink}>Abrir histórico</Link>}>
          {recent.length === 0 ? <p className="text-sm text-white/60">Nada aconteceu ainda.</p> : <Entries entries={recent} leadId={lead.id} canRemove={false} />}
        </Block>
      </div>
    </div>
  );
}

function Card({ patient, now }: { patient: PatientCard; now: Date }) {
  const today = dayKeyInZone(now, CRM_TIME_ZONE);
  const relation = PATIENT_RELATIONS.find((item) => item.value === patient.relation)?.label;
  const facts = [patient.birthDate ? `${ageOn(patient.birthDate, today)} anos` : null, relation].filter(Boolean).join(" · ");
  const away = !patient.nextVisitAt && patient.lastVisitAt ? Math.floor((now.getTime() - patient.lastVisitAt.getTime()) / 86_400_000) : 0;
  const alert = patient.openQuote
    ? `Orçamento em aberto${patient.openQuote.valueCents === null ? "" : `: ${formatBRL(patient.openQuote.valueCents)}`}`
    : away > AWAY_AFTER_DAYS ? `${Math.floor(away / 30)} meses sem vir` : null;

  return (
    <li className="min-w-0 rounded-control border border-ink/10 p-4 panel:border-white/10">
      <p className="break-words text-sm font-semibold text-white">{displayName(patient.name)}</p>
      <p className="text-xs text-white/55">{facts || "Idade não informada"}</p>
      <dl className="mt-3 space-y-1 text-xs">
        {[["Última consulta", patient.lastVisitAt ? dateLabel(patient.lastVisitAt) : "Nenhuma"], ["Faltas", String(patient.misses)]].map(([label, value]) => (
          <div key={label} className="flex justify-between gap-2"><dt className="text-white/55">{label}</dt><dd className="tabular-nums text-white">{value}</dd></div>
        ))}
        <div className="flex justify-between gap-2">
          <dt className="text-white/55">Próxima consulta</dt>
          <dd className={patient.nextVisitAt ? "font-semibold tabular-nums text-success" : "text-white"}>{patient.nextVisitAt ? dateTimeLabel(patient.nextVisitAt) : "Nada marcado"}</dd>
        </div>
      </dl>
      {alert && <p className="mt-3 rounded-control bg-signal/15 px-2 py-1 text-xs font-semibold text-signal-ink panel:text-signal">{alert}</p>}
    </li>
  );
}
