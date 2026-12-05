import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft, MessageSquare } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { PageHeader } from "@/components/ui/page-header";
import { SectionNav } from "@/components/ui/section-nav";
import { maskCep } from "@/lib/br-lead";
import { calendarDateLabel } from "@/lib/calendar-date";
import { dateLabel, dateTimeLabel, initials, phoneLabel, timeLabel } from "@/lib/format";
import { hasPermission } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { requirePagePermission } from "@/lib/session";
import { reasonLabel } from "@/modules/agent-engine/disqualify";
import { HISTORY_FILTERS, type HistoryEntry } from "@/modules/contacts/history";
import { loadContactProfile, type ContactProfile } from "@/modules/contacts/profile";
import { personalValues, SEXES } from "@/modules/contacts/personal";
import { contactStatus } from "@/modules/contacts/status";
import { contactProfileData } from "@/modules/crm/contact-profile";
import { crmOriginLabel } from "@/modules/crm/lead-origin";
import { getWhatsAppProviderForInstance } from "@/modules/whatsapp/meta-config";
import { isReadyChannel, listWhatsappChannels } from "@/modules/whatsapp/instances";
import { memberUnitScope } from "@/modules/units/units";
import { SendMessageDialog } from "../SendMessageDialog";
import { ContactForm } from "./ContactForm";
import { NoteForm, RemoveNote } from "./Notes";

export const metadata: Metadata = { title: "Contato" };

const KIND_NAMES: Record<HistoryEntry["kind"], string> = {
  nota: "Anotação", consulta: "Agenda", atendimento: "Atendimento", etapa: "Etapa", contato: "Contato",
};

export default async function ContatoPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ secao?: string | string[]; tipo?: string | string[] }>;
}) {
  const { tenantId, member } = await requirePagePermission("conversas:ver");
  const canAttend = hasPermission(member, "conversas:atender");
  const [{ id }, query, scope, tenant] = await Promise.all([
    params,
    searchParams,
    memberUnitScope(tenantId, member),
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { crmEnabled: true, status: true } }),
  ]);
  const showCrm = Boolean(tenant?.crmEnabled && tenant.status === "active" && hasPermission(member, "crm:ver"));
  const [contact, channels] = await Promise.all([
    loadContactProfile({ tenantId, leadId: id, scope, showCrm }),
    listWhatsappChannels(tenantId),
  ]);
  if (!contact) notFound();

  const { lead } = contact;
  const name = lead.name?.trim() || "Sem nome";
  const section = query.secao === "historico" ? "historico" : "perfil";
  const base = `/contatos/${lead.id}`;
  const status = contactStatus(lead.status);
  const connected = channels.some(
    (c) => (!scope?.ids || scope.ids.includes(c.unitId ?? scope.primaryId))
      && isReadyChannel(c) && getWhatsAppProviderForInstance(c).isConfigured(),
  );

  return (
    <div className="mx-auto w-full max-w-[86rem] space-y-5">
      <PageHeader
        eyebrow="contatos"
        title="Contato"
        actions={<ButtonLink variant="ghost" size="sm" href="/contatos"><ArrowLeft size={14} aria-hidden />Todos os contatos</ButtonLink>}
      />
      <div className="grid items-start gap-4 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-5">
        <SectionNav
          label="Seções do contato"
          current={section}
          groups={[{ label: "Contato", items: [
            { key: "perfil", href: base, label: "Perfil", icon: "profile" },
            { key: "historico", href: `${base}?secao=historico`, label: "Histórico", icon: "timeline" },
          ] }]}
        />
        <div className="min-w-0 space-y-4 lg:space-y-5">
          <Card className="settings-surface flex flex-wrap items-center gap-4 p-5 lg:p-6">
            <span aria-hidden className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-iris font-display text-lg font-semibold text-white">
              {initials(lead.name ?? "") || "?"}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="break-words font-display text-xl font-semibold text-white">{name}</h2>
                <Badge tone={status.tone}>{status.label}</Badge>
              </div>
              <p className="mt-1 text-sm text-white/60">{phoneLabel(lead.phone)}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {lead.conversation && (
                <ButtonLink variant="outline" size="sm" href={`/conversas?id=${lead.conversation.id}`}>
                  <MessageSquare size={14} aria-hidden />
                  Conversar
                </ButtonLink>
              )}
              {canAttend && <SendMessageDialog contact={{ id: lead.id, name: lead.name ?? "", phone: lead.phone, isSandbox: false }} canSend={connected} />}
            </div>
          </Card>

          {section === "perfil"
            ? <Profile contact={contact} canAttend={canAttend} tenantId={tenantId} />
            : <History contact={contact} canAttend={canAttend} base={base} filter={HISTORY_FILTERS.find((item) => item.value === query.tipo)?.value} />}
        </div>
      </div>
    </div>
  );
}

function Block({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <Card className="settings-surface min-w-0 p-5 lg:p-6">
      <CardTitle hint={hint}>{title}</CardTitle>
      {children}
    </Card>
  );
}

function Facts({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
      {rows.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-xs text-white/55">{label}</dt>
          <dd className="break-words text-sm text-white">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Profile({ contact, canAttend, tenantId }: { contact: ContactProfile; canAttend: boolean; tenantId: string }) {
  const { lead, people } = contact;
  const profile = contactProfileData(lead, contact.variableDefinitions);
  // O endereço tem os próprios campos; {{endereco}} não aparece como um segundo.
  const data = { ...profile, fields: profile.fields?.filter((field) => field.key !== "endereco") ?? null };
  const personal = personalValues(lead.name, lead);
  const ad = [lead.adOrigin?.code, lead.adOrigin?.name].filter(Boolean).join(" · ");
  const agent = lead.conversation?.agent?.tenantId === tenantId ? lead.conversation.agent.name : null;
  const rows: [string, string][] = [
    ["Chegou por", [crmOriginLabel(lead.originChannel, Boolean(lead.adOrigin)), ad].filter(Boolean).join(" · ")],
    ["Contato desde", dateLabel(lead.createdAt)],
    ["Primeira mensagem", contact.firstMessageAt ? dateTimeLabel(contact.firstMessageAt) : "Nenhuma ainda"],
    ["Última mensagem", contact.lastMessageAt ? dateTimeLabel(contact.lastMessageAt) : "Nenhuma ainda"],
    ["Mensagens na conversa", (lead.conversation?._count.messages ?? 0).toLocaleString("pt-BR")],
    ...(agent ? [["Agente", agent] as [string, string]] : []),
    ...(lead.stage ? [["Etapa no CRM", lead.stage.name] as [string, string]] : []),
    ...(lead.tags.length ? [["Etiquetas", lead.tags.join(", ")] as [string, string]] : []),
    ...(lead.disqualifiedReason ? [["Fora do perfil", reasonLabel(lead.disqualifiedReason)] as [string, string]] : []),
  ];

  return (
    <>
      <Block title="Informações" hint="Quem conversa por este número. O original do WhatsApp fica guardado.">
        {canAttend
          ? <ContactForm leadId={lead.id} data={data} personal={personal} saidAddress={contact.saidAddress} />
          : <Facts rows={[["Nome", data.name || "Sem nome"], ["Nome no WhatsApp", data.whatsappName ?? "Não informado"],
              ["Data de nascimento", personal.birthDate ? calendarDateLabel(personal.birthDate) : "Não informada"],
              ["Sexo", SEXES.find((item) => item.value === personal.sex)?.label ?? "Não informado"],
              ["CEP", personal.zipCode ? maskCep(personal.zipCode) : "Não informado"],
              ["Endereço", [personal.street, personal.addressNumber, personal.complement, personal.neighborhood, personal.city, personal.state].filter(Boolean).join(", ") || contact.saidAddress || "Não informado"],
              ...(data.fields ?? []).map((field): [string, string] => [field.key, field.value || "Não informado"])]} />}
      </Block>
      <div className="grid items-start gap-4 xl:grid-cols-2 lg:gap-5">
        <Block title="Sobre o contato">
          <Facts rows={rows} />
        </Block>
        <Block title="Pessoas atendidas" hint="Quem foi atendido nos agendamentos deste número: o próprio contato ou alguém por quem ele marcou.">
          {people.length === 0
            ? <p className="text-sm text-white/60">Nenhum agendamento com o nome de quem será atendido.</p>
            : (
              <ul className="divide-y divide-white/10">
                {people.map((person) => (
                  <li key={person.name} className="py-2 first:pt-0 last:pb-0">
                    <p className="break-words text-sm font-medium text-white">{person.name}</p>
                    <p className="text-xs text-white/55">
                      {person.appointments} agendamento{person.appointments === 1 ? "" : "s"} · mais recente: {person.lastSubject}, {dateLabel(person.lastAt)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
        </Block>
      </div>
      {lead.conversation?.summary && (
        <Block title="Resumo da conversa">
          <p className="whitespace-pre-line text-sm leading-relaxed text-white/80">{lead.conversation.summary}</p>
        </Block>
      )}
    </>
  );
}

function History({ contact, canAttend, base, filter }: { contact: ContactProfile; canAttend: boolean; base: string; filter?: HistoryEntry["kind"] }) {
  const entries = filter ? contact.history.filter((entry) => entry.kind === filter) : contact.history;
  return (
    <Block title="Histórico" hint="O que aconteceu com este contato, do mais recente ao mais antigo, com as anotações da equipe.">
      <div className="space-y-4">
        {canAttend && <NoteForm leadId={contact.lead.id} />}
        <FilterTabs
          label="Filtrar histórico"
          active={filter ?? "tudo"}
          options={[{ key: "tudo", label: "Tudo" }, ...HISTORY_FILTERS
            .filter((item) => item.value !== "etapa" || contact.lead.stage)
            .map((item) => ({ key: item.value, label: item.label }))]}
          href={(key) => `${base}?secao=historico${key === "tudo" ? "" : `&tipo=${key}`}`}
        />
        {contact.truncated && <p className="text-xs text-white/55">Mostrando só os registros mais recentes.</p>}
        {entries.length === 0
          ? <EmptyState title="Nada aqui ainda" description={canAttend ? "Anote o que a equipe precisa lembrar sobre este contato." : "Os registros deste contato aparecem aqui."} className="py-8" />
          : (
            <ol className="divide-y divide-white/10">
              {entries.map((entry) => (
                <li key={entry.id} className="flex items-start gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-white/55">
                      {KIND_NAMES[entry.kind]} · <time dateTime={entry.at.toISOString()}>{dateLabel(entry.at)}, {timeLabel(entry.at)}</time>
                    </p>
                    <p className="mt-0.5 whitespace-pre-line break-words text-sm text-white">{entry.title}</p>
                    {entry.details && <p className="mt-0.5 break-words text-xs text-white/55">{entry.details}</p>}
                  </div>
                  {canAttend && entry.noteId && <RemoveNote leadId={contact.lead.id} noteId={entry.noteId} />}
                </li>
              ))}
            </ol>
          )}
      </div>
    </Block>
  );
}
