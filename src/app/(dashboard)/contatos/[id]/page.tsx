import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft, MessageSquare } from "lucide-react";
import Link from "next/link";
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
import { logProtectedFailure } from "@/lib/protected-log";
import { requirePagePermission } from "@/lib/session";
import { reasonLabel } from "@/modules/agent-engine/disqualify";
import { HISTORY_FILTERS, type HistoryEntry } from "@/modules/contacts/history";
import { loadContactProfile, type ContactProfile } from "@/modules/contacts/profile";
import { personalValues, SEXES } from "@/modules/contacts/personal";
import { loadContactErasureRequest } from "@/modules/contacts/privacy-erasure-request";
import { erasureApproval } from "@/modules/contacts/privacy-erasure-delivery";
import { loadContactPrivacyImpact } from "@/modules/contacts/privacy-impact";
import { contactStatus } from "@/modules/contacts/status";
import { contactProfileData } from "@/modules/crm/contact-profile";
import { CRM_ORIGIN_OPTIONS, crmOriginLabel } from "@/modules/crm/lead-origin";
import { listCrmUsers } from "@/modules/crm/board";
import { NICHES } from "@/modules/client-profile/niches";
import { listFunnels } from "@/modules/opportunities/board";
import { DECLARED_ORIGINS } from "@/modules/contacts/relationship-shape";
import { SITUATION_LABELS } from "@/modules/contacts/situation";
import { CrmCompleteTask, CrmTaskForm } from "../../crm/CrmLeadForms";
import { getWhatsAppProviderForInstance } from "@/modules/whatsapp/meta-config";
import { isReadyChannel, listWhatsappChannels } from "@/modules/whatsapp/instances";
import { memberUnitScope } from "@/modules/units/units";
import { SendMessageDialog } from "../SendMessageDialog";
import { ContactForm } from "./ContactForm";
import { Links } from "./Links";
import { Opportunities } from "./Opportunities";
import { PrivacyErasurePanel } from "./PrivacyErasurePanel";
import { PrivacyExportForm } from "./PrivacyExportForm";
import { PrivacyImpactPanel } from "./PrivacyImpactPanel";
import { RelationshipForm } from "./RelationshipForm";
import { NoteForm, RemoveNote } from "./Notes";

export const metadata: Metadata = { title: "Contato" };

const KIND_NAMES: Record<HistoryEntry["kind"], string> = {
  nota: "Anotação", consulta: "Agenda", atendimento: "Atendimento", etapa: "Etapa", contato: "Contato",
  mensagem: "Conversa", campanha: "Disparo", oportunidade: "Oportunidade",
};

const SECTIONS = [
  { key: "visao", label: "Visão geral", icon: "status" },
  { key: "linha", label: "Linha do tempo", icon: "timeline" },
  { key: "oportunidades", label: "Oportunidades", icon: "business" },
  { key: "perfil", label: "Perfil", icon: "profile" },
  { key: "ligacoes", label: "Ligações", icon: "relationship" },
  { key: "privacidade", label: "Privacidade", icon: "security" },
] as const;

const INTERESTS = NICHES.odontologia.specialties.map(({ value, label }) => ({ value, label }));

export default async function ContatoPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ secao?: string | string[]; tipo?: string | string[]; exportacao?: string | string[]; impacto?: string | string[] }>;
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
  const canOperate = showCrm && hasPermission(member, "crm:operar");
  const [contact, channels] = await Promise.all([
    loadContactProfile({ tenantId, leadId: id, scope, showCrm }),
    listWhatsappChannels(tenantId),
  ]);
  if (!contact) notFound();
  const [funnels, users] = await Promise.all([
    contact.funnels ? listFunnels(tenantId) : [],
    listCrmUsers(tenantId),
  ]);

  const { lead } = contact;
  const name = lead.name?.trim() || "Sem nome";
  const canManagePrivacy = tenant?.status === "active" && !member.impersonating
    && member.actorUserId === member.userId && hasPermission(member, "pacientes:lgpd");
  const canReviewErasure = canManagePrivacy && (member.teamRole === "OWNER" || member.teamRole === "ADMIN");
  const sections = SECTIONS.filter((item) => {
    if (item.key === "oportunidades") return Boolean(contact.funnels);
    if (item.key === "privacidade") return canManagePrivacy;
    return true;
  });
  const exportError = query.exportacao === "invalida" || query.exportacao === "indisponivel" || query.exportacao === "arquivo-grande"
    ? query.exportacao : undefined;
  // `historico` é o endereço anterior da linha do tempo.
  const asked = query.secao === "historico" ? "linha" : query.secao ?? (exportError ? "privacidade" : undefined);
  const section = sections.find((item) => item.key === asked)?.key ?? "visao";
  const [privacyImpact, erasureRequest] = await Promise.all([
    section === "privacidade" && query.impacto === "1" ? loadContactPrivacyImpact(tenantId, member, lead.id).catch(() => {
        logProtectedFailure("[contatos] não foi possível consultar a prévia de eliminação");
        return null;
      }) : undefined,
    section === "privacidade" ? loadContactErasureRequest(tenantId, member, lead.id).catch(() => {
      logProtectedFailure("[contatos] não foi possível consultar a solicitação de eliminação");
      return undefined;
    }) : undefined,
  ]);
  const base = `/contatos/${lead.id}`;
  const referrer = contact.links.find((link) => link.kind === "referred" && !link.outgoing)?.other;
  const askedToStop = lead.conversation?.followUpReason === "stop";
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
          groups={[{ label: "Contato", items: sections
            .map((item) => ({ ...item, href: item.key === "visao" ? base : `${base}?secao=${item.key}` })) }]}
        />
        <div className="min-w-0 space-y-4 lg:space-y-5">
          <Card className="settings-surface flex flex-wrap items-center gap-4 p-5 lg:p-6">
            <span aria-hidden className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-iris font-display text-lg font-semibold text-white">
              {initials(lead.name ?? "") || "?"}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="break-words font-display text-xl font-semibold text-white">{name}</h2>
                {contact.situation
                  ? <Badge tone={contact.situation === "patient_active" ? "success" : "iris"}>{SITUATION_LABELS[contact.situation]}</Badge>
                  : <Badge tone={status.tone}>{status.label}</Badge>}
                {(lead.optOutAt || askedToStop) && <Badge tone="warn">Não enviar disparos</Badge>}
              </div>
              <p className="mt-1 text-sm text-white/60">{phoneLabel(lead.phone)}</p>
              <p className="mt-1 break-words text-xs text-white/55">
                Responsável: {lead.ownerName ?? "ninguém"} · {crmOriginLabel(lead.originChannel, Boolean(lead.adOrigin))}
                {referrer && <> · Indicado por <Link href={`/contatos/${referrer.id}`} className="text-white hover:underline">{referrer.name?.trim() || "Sem nome"}</Link></>}
              </p>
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

          {section === "visao" && <Overview contact={contact} base={base} users={users} funnels={funnels} showCrm={showCrm} canOperate={canOperate} name={name} />}
          {section === "linha" && <History contact={contact} canAttend={canAttend} base={base} filter={HISTORY_FILTERS.find((item) => item.value === query.tipo)?.value} />}
          {section === "oportunidades" && (
            <Block title="Oportunidades" hint="Cada negócio com este contato, ao longo do tempo.">
              <Opportunities contact={{ leadId: lead.id, name }} opportunities={contact.opportunities} funnels={funnels} interests={INTERESTS}
                canOperate={canOperate} empty="Nenhuma oportunidade ainda." />
            </Block>
          )}
          {section === "perfil" && (
            <>
              <Profile contact={contact} canAttend={canAttend} tenantId={tenantId} />
              {canAttend && (
                <Block title="Relacionamento" hint="Quem cuida deste contato e o que ele aceita receber.">
                  <RelationshipForm key={`${lead.ownerUserId}:${lead.originChannel}:${lead.optOutAt?.getTime()}`} leadId={lead.id}
                    ownerUserId={lead.ownerUserId ?? ""} users={users} origin={lead.originChannel ?? ""}
                    origins={!lead.adOrigin && (!lead.originChannel || DECLARED_ORIGINS.includes(lead.originChannel))
                      ? DECLARED_ORIGINS.map((value) => ({ value, label: CRM_ORIGIN_OPTIONS[value as keyof typeof CRM_ORIGIN_OPTIONS] })) : []}
                    originLabel={crmOriginLabel(lead.originChannel, Boolean(lead.adOrigin))}
                    optedOut={Boolean(lead.optOutAt)} askedToStop={askedToStop} />
                </Block>
              )}
            </>
          )}
          {section === "ligacoes" && (
            <Block title="Ligações" hint="Família, quem é responsável por quem e quem indicou.">
              <Links leadId={lead.id} links={contact.links} canAttend={canAttend} />
            </Block>
          )}
          {section === "privacidade" && (
            <>
              <Block title="Exportar dados do contato">
                <PrivacyExportForm contactId={lead.id} error={exportError} />
              </Block>
              <div id="previa-de-eliminacao" className="scroll-mt-4">
                <Block title="Prévia de eliminação">
                  <PrivacyImpactPanel base={base} impact={privacyImpact} />
                </Block>
              </div>
              <Block title="Solicitação de eliminação">
                <PrivacyErasurePanel key={lead.id} leadId={lead.id} canReview={canReviewErasure}
                  executionEnabled={canReviewErasure && Boolean(erasureApproval(tenantId))}
                  canSuppress={/^\+?\d{8,15}$/.test(lead.phone) && !lead.optOutAt && !askedToStop}
                  hasPreview={Boolean(privacyImpact)} request={erasureRequest && {
                  ...erasureRequest, requestedAt: erasureRequest.requestedAt.toISOString(),
                  reviewedAt: erasureRequest.reviewedAt?.toISOString() ?? null,
                  reviewReference: canReviewErasure ? erasureRequest.reviewReference : null,
                }} />
              </Block>
            </>
          )}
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
    // Com os funis, a etapa aparece nas oportunidades.
    ...(lead.stage && !contact.funnels ? [["Etapa no CRM", lead.stage.name] as [string, string]] : []),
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
    <Block title="Linha do tempo" hint="O que aconteceu com este contato, do mais recente ao mais antigo, com as anotações da equipe.">
      <div className="space-y-4">
        {canAttend && <NoteForm leadId={contact.lead.id} />}
        <FilterTabs
          label="Filtrar linha do tempo"
          active={filter ?? "tudo"}
          options={[{ key: "tudo", label: "Tudo" }, ...HISTORY_FILTERS
            .filter((item) => (item.value !== "etapa" || contact.lead.stage) && (item.value !== "oportunidade" || contact.funnels))
            .map((item) => ({ key: item.value, label: item.label }))]}
          href={(key) => `${base}?secao=linha${key === "tudo" ? "" : `&tipo=${key}`}`}
        />
        {contact.truncated && <p className="text-xs text-white/55">Mostrando só os registros mais recentes.</p>}
        {entries.length === 0
          ? <EmptyState title="Nada aqui ainda" description={canAttend ? "Anote o que a equipe precisa lembrar sobre este contato." : "Os registros deste contato aparecem aqui."} className="py-8" />
          : <Entries entries={entries} leadId={contact.lead.id} canRemove={canAttend} />}
      </div>
    </Block>
  );
}

function Entries({ entries, leadId, canRemove }: { entries: HistoryEntry[]; leadId: string; canRemove: boolean }) {
  return (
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
          {canRemove && entry.noteId && <RemoveNote leadId={leadId} noteId={entry.noteId} />}
        </li>
      ))}
    </ol>
  );
}

/** O que importa agora: o próximo contato, o que está em aberto e o que acabou de acontecer. */
function Overview({ contact, base, users, funnels, showCrm, canOperate, name }: {
  contact: ContactProfile; base: string; users: { id: string; name: string }[];
  funnels: Awaited<ReturnType<typeof listFunnels>>; showCrm: boolean; canOperate: boolean; name: string;
}) {
  const [next, ...others] = contact.tasks;
  const open = contact.opportunities.filter(({ stage }) => stage.outcome === "open");
  const recent = contact.history.slice(0, 5);
  return (
    <>
      {showCrm && (
        <Block title="Próximo contato" hint="A tarefa pendente mais próxima deste contato.">
          <div className="space-y-4">
            {!next ? <p className="text-sm text-white/60">Sem próximo passo marcado.</p> : (
              <ul className="divide-y divide-white/10">
                {[next, ...others].map((task, index) => (
                  <li key={task.id} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0 flex-1 basis-56">
                      <p className={index ? "break-words text-sm text-white/80" : "break-words text-sm font-medium text-white"}>{task.text}</p>
                      <p className="text-xs text-white/55">
                        <time dateTime={task.dueAt.toISOString()}>{dateTimeLabel(task.dueAt)}</time> · {task.assignee ?? "Sem responsável"}
                        {task.dueAt < new Date() && <span className="text-warn"> · atrasado</span>}
                      </p>
                    </div>
                    {canOperate && <CrmCompleteTask leadId={contact.lead.id} taskId={task.id} label={task.text} />}
                  </li>
                ))}
              </ul>
            )}
            {canOperate && (
              <details>
                <summary className="w-fit cursor-pointer text-sm text-signal hover:underline">Marcar um contato</summary>
                <div className="mt-3"><CrmTaskForm leadId={contact.lead.id} users={users} /></div>
              </details>
            )}
          </div>
        </Block>
      )}
      {contact.funnels && (
        <Block title="Oportunidades abertas">
          <Opportunities contact={{ leadId: contact.lead.id, name }} opportunities={open} funnels={funnels} interests={INTERESTS}
            canOperate={canOperate} empty="Nenhuma oportunidade aberta." />
        </Block>
      )}
      <Block title="Últimas interações">
        {recent.length === 0 ? <p className="text-sm text-white/60">Nada aconteceu ainda.</p> : <Entries entries={recent} leadId={contact.lead.id} canRemove={false} />}
        <ButtonLink href={`${base}?secao=linha`} variant="outline" size="sm" className="mt-3">Ver a linha do tempo</ButtonLink>
      </Block>
    </>
  );
}
