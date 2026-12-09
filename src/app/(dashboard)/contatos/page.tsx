import type { Metadata } from "next";
import Link from "next/link";
import { UsersRound, UserPlus, UserRound, MessageSquare, Plus } from "lucide-react";
import { requirePagePermission } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { getWhatsAppProviderForInstance } from "@/modules/whatsapp/meta-config";
import { isReadyChannel, listWhatsappChannels } from "@/modules/whatsapp/instances";
import { Card } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { InfoHint } from "@/components/ui/info-hint";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { ContactSearchForm } from "@/components/ui/contact-search-form";
import { SendMessageDialog, type ContactRef } from "./SendMessageDialog";
import { EditContactDialog } from "./EditContactDialog";
import { contactStatus } from "@/modules/contacts/status";
import { contactProfileData } from "@/modules/crm/contact-profile";
import { conversationWhereForUnits, memberUnitScope } from "@/modules/units/units";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { dateTimeLabel } from "@/lib/format";
import { CONTACT_TABS, loadContactList, RECENT_DAYS, type ContactListRow, type ContactTab } from "@/modules/contacts/list";
import { inVocabulary } from "@/modules/contacts/labels";
import { vocabularyOf } from "@/lib/vocabulary";
import { channelLabel } from "@/modules/contacts/next-contact";
import { SITUATION_LABELS } from "@/modules/contacts/situation";

export const metadata: Metadata = { title: "Contatos" };

const NAME_LINK = "rounded-control font-display text-sm font-semibold text-ink underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris panel:text-white";

function NewContactLink({ label = "Novo contato" }: { label?: string }) {
  return (
    <ButtonLink size="sm" variant="soft" href="/contatos/novo">
      <Plus size={16} aria-hidden />
      {label}
    </ButtonLink>
  );
}

function relativeTime(date: Date): string {
  const diff = Date.now() - date.getTime();
  const min = Math.floor(diff / 60_000);
  if (min < 1) return "agora";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d} d`;
  return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

type Params = { q?: string; aba?: string; passo?: string };

/** Mantém busca e filtros ao trocar um deles. */
function listHref(params: Params) {
  const query = new URLSearchParams(Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1])));
  return query.size ? `/contatos?${query}` : "/contatos";
}

export default async function ContatosPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const { tenantId, member } = await requirePagePermission("conversas:ver");
  // SEG-05: quem só vê (Visualizador) não adiciona, não escreve e não edita contato.
  const canAttend = hasPermission(member, "conversas:atender");
  const [scope, tenant, query] = await Promise.all([
    memberUnitScope(tenantId, member),
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { status: true, crmEnabled: true, funnelBoardEnabledAt: true, businessSegment: true, profile: { select: { niche: true } } } }),
    searchParams,
  ]);
  const canAdd = canAttend && (!scope?.ids || scope.ids.includes(scope.primaryId));
  const showCrm = Boolean(tenant?.crmEnabled && tenant.status === "active" && hasPermission(member, "crm:ver"));
  const funnels = showCrm && Boolean(tenant?.funnelBoardEnabledAt);
  const vocabulary = vocabularyOf(tenant?.profile?.niche ?? tenant?.businessSegment);
  const title = vocabulary.contacts;
  const search = (query.q ?? "").trim();
  const tab: ContactTab = funnels ? CONTACT_TABS.find(({ key }) => key === query.aba)?.key ?? "todos" : "todos";
  const withoutNext = !showCrm ? null : query.passo === "sem" ? "recent" as const : query.passo === "sem-todos" ? "all" as const : null;
  const filters: Params = { q: search, aba: tab === "todos" ? undefined : tab, passo: withoutNext ? query.passo : undefined };

  const [list, channels, recentConvs] = await Promise.all([
    loadContactList({ tenantId, scope, search, showCrm, funnels, tab, withoutNext }),
    listWhatsappChannels(tenantId),
    // Sugestões: as 3 conversas mais recentes (com número real) para continuar.
    prisma.conversation.findMany({
      where: { tenantId, isTest: false, ...(scope && conversationWhereForUnits(scope)) },
      orderBy: { updatedAt: "desc" },
      take: 3,
      include: {
        lead: true,
        messages: { orderBy: { createdAt: "desc" }, take: 1 },
      },
    }),
  ]);

  // A tela mostra conexões do recorte. O canal efetivo depende do contato.
  const connected = channels.some(
    (c) => (!scope?.ids || scope.ids.includes(c.unitId ?? scope.primaryId))
      && isReadyChannel(c) && getWhatsAppProviderForInstance(c).isConfigured(),
  );

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col gap-4">
      <PageHeader
        eyebrow={title.toLowerCase()}
        title={title}
        hint={canAdd
          ? "Quem já falou com seu agente — e qualquer número que você quiser adicionar para mandar uma mensagem."
          : "Contatos das unidades que você pode consultar."}
        actions={canAdd ? <NewContactLink /> : undefined}
      />

      {!connected && (
        <Alert tone="warn">
          WhatsApp não conectado. Conecte na tela{" "}
          <span className="font-mono uppercase">WhatsApp</span> para enviar mensagens.
        </Alert>
      )}

      {recentConvs.length > 0 && (
        <section aria-label="Conversas recentes">
          <h2 className="font-display flex items-center gap-1.5 text-lg font-semibold text-ink panel:text-white">
            Continuar conversa
            <InfoHint label="continuar conversa">
              Os últimos contatos que conversaram com você — mande uma mensagem ou abra a conversa.
            </InfoHint>
          </h2>
          <div className="mt-3 grid gap-4 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {recentConvs.map((conv) => {
              const lead = conv.lead;
              const last = conv.messages[0];
              const contact: ContactRef = {
                id: lead.id,
                name: lead.name ?? "",
                phone: lead.phone,
                isSandbox: lead.isTest,
              };
              return (
                <Card key={conv.id} className="flex flex-col gap-3 p-4">
                  <div className="min-w-0">
                    <Link href={`/contatos/${lead.id}`} className={NAME_LINK}>
                      {lead.name || "Sem nome"}
                    </Link>
                    <p className="mt-0.5 font-mono text-micro text-neutral panel:text-white/50">
                      {lead.phone}
                    </p>
                  </div>
                  {conv.summary ? (
                    // O resumo ganha do "última mensagem" quando existe: numa
                    // conversa longa, a última mensagem sozinha ("ok, obrigado")
                    // não diz nada sobre o que o cliente quer.
                    <div>
                      <p className="font-mono text-micro uppercase tracking-[0.15em] text-neutral panel:text-white/50">
                        Resumo
                      </p>
                      <p className="mt-1 line-clamp-3 whitespace-pre-line text-sm leading-snug text-neutral panel:text-white/60">
                        {conv.summary}
                      </p>
                    </div>
                  ) : (
                    last && (
                      <p className="line-clamp-2 text-sm leading-snug text-neutral panel:text-white/60">
                        {last.content}
                      </p>
                    )
                  )}
                  <div className="mt-auto flex flex-wrap items-center gap-2">
                    <ButtonLink variant="outline" size="sm" href={`/conversas?id=${conv.id}`}>
                      <MessageSquare size={14} aria-hidden />
                      Conversar
                    </ButtonLink>
                    {canAttend && <SendMessageDialog contact={contact} canSend={connected} />}
                  </div>
                </Card>
              );
            })}
          </div>
        </section>
      )}

      <Card className="flex min-h-0 flex-col p-0">
        <div className="space-y-3 border-b border-ink/10 p-4 panel:border-white/10">
          <ContactSearchForm path="/contatos" query={{ q: search, ...(filters.aba && { aba: filters.aba }), ...(filters.passo && { passo: filters.passo }) }} label="Buscar contato por nome ou telefone" />
          {(funnels || showCrm) && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              {funnels ? (
                <FilterTabs label="Filtrar por situação" accent="signal" active={tab}
                  options={CONTACT_TABS.map(({ key, label }) => ({ key, label: inVocabulary(label, vocabulary), count: list.tabCounts[key] }))}
                  href={(key) => listHref({ ...filters, aba: key === "todos" ? undefined : key })} />
              ) : <span />}
              {showCrm && (
                <ButtonLink variant={withoutNext ? "action" : "outline"} size="sm" aria-current={withoutNext ? "true" : undefined}
                  href={listHref({ ...filters, passo: withoutNext ? undefined : "sem" })}>
                  Sem próximo passo
                  <Badge tone={list.withoutNext.recent ? "warn" : "neutral"}>{list.withoutNext.recent}</Badge>
                </ButtonLink>
              )}
            </div>
          )}
          {withoutNext && (
            <p className="text-xs text-white/60">
              {withoutNext === "recent"
                ? <>Quem teve interação nos últimos {RECENT_DAYS} dias e não tem contato marcado.{" "}
                    {list.withoutNext.all > list.withoutNext.recent && <Link href={listHref({ ...filters, passo: "sem-todos" })} className="text-signal hover:underline">Ver todos sem próximo passo ({list.withoutNext.all})</Link>}</>
                : <>Todos sem contato marcado.{" "}<Link href={listHref({ ...filters, passo: "sem" })} className="text-signal hover:underline">Só com interação recente ({list.withoutNext.recent})</Link></>}
            </p>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {list.rows.length === 0 ? (
            filters.aba || filters.passo ? (
              <EmptyState icon={UsersRound} title={withoutNext ? "Ninguém sem próximo passo aqui" : "Ninguém neste filtro"}
                description={withoutNext ? "Todos deste recorte têm um contato marcado ou não podem ser procurados." : "Troque o filtro ou ajuste a busca."}
                action={<ButtonLink variant="outline" size="sm" href={listHref({ q: search })}>Ver todos</ButtonLink>} className="py-10" />
            ) : (
              <EmptyState
                icon={search ? UsersRound : UserPlus}
                title={search ? "Ninguém com esse nome ou número" : "Nenhum contato ainda"}
                description={
                  (search ? "Ajuste a busca para achar o contato." : "Quando um cliente falar com seu agente, ele aparece aqui.")
                    + (canAdd ? " Você também pode adicionar um número para mandar a primeira mensagem." : "")
                }
                action={search || !canAdd ? undefined : <NewContactLink label="Adicionar o primeiro contato" />}
                className="py-10"
              />
            )
          ) : (
            <ul className="divide-y divide-ink/5 panel:divide-white/10">
              {list.rows.map((row) => {
                const { lead } = row;
                const status = contactStatus(lead.status);
                const last = lead.conversation?.messages[0];
                const summary = lead.conversation?.summary ?? null;
                const contact: ContactRef = {
                  id: lead.id,
                  name: lead.name ?? "",
                  phone: lead.phone,
                  isSandbox: lead.isTest,
                };
                return (
                  <li
                    key={lead.id}
                    className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-control px-2 py-3 transition-colors hover:bg-ink/[0.03] panel:hover:bg-white/5"
                  >
                    <div className="min-w-0 flex-1 basis-64">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/contatos/${lead.id}`} className={NAME_LINK}>
                          {lead.name || "Sem nome"}
                        </Link>
                        {row.situation
                          ? <Badge tone={row.situation === "patient_active" ? "success" : "iris"}>{inVocabulary(SITUATION_LABELS[row.situation], vocabulary)}</Badge>
                          : <Badge tone={status.tone}>{status.label}</Badge>}
                      </div>
                      <p className="mt-0.5 font-mono text-micro text-neutral panel:text-white/50">
                        {lead.phone}
                        {lead.whatsappName && lead.whatsappName !== lead.name && ` · no WhatsApp: ${lead.whatsappName}`}
                      </p>
                      {summary ? (
                        <p className="mt-1 line-clamp-2 whitespace-pre-line text-sm leading-snug text-neutral panel:text-white/60">
                          {summary}
                        </p>
                      ) : (
                        last && (
                          <p className="mt-1 truncate text-sm text-neutral panel:text-white/60">
                            {last.content}
                          </p>
                        )
                      )}
                    </div>

                    <RowFacts row={row} showCrm={showCrm} funnels={funnels} />

                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-mono text-micro text-neutral panel:text-white/40">
                        {lead.conversation ? relativeTime(lead.conversation.updatedAt) : "—"}
                      </span>
                      <ButtonLink variant="ghost" size="sm" href={`/contatos/${lead.id}`} aria-label={`Ver perfil de ${lead.name || lead.phone}`}>
                        <UserRound size={14} aria-hidden />
                        Perfil
                      </ButtonLink>
                      {canAttend && <EditContactDialog leadId={lead.id} data={contactProfileData(lead,
                        lead.conversation?.agent?.tenantId === tenantId ? lead.conversation.agent.variableDefinitions : null)} />}
                      {canAttend && <SendMessageDialog contact={contact} canSend={connected} />}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Card>
    </div>
  );
}

/** Próximo contato, oportunidades abertas e responsável de cada linha. */
function RowFacts({ row, showCrm, funnels }: { row: ContactListRow; showCrm: boolean; funnels: boolean }) {
  return (
    <div className="min-w-0 basis-full space-y-0.5 text-xs text-neutral panel:text-white/60 xl:basis-72">
      {showCrm && (row.next ? (
        <p className="line-clamp-2 break-words text-ink panel:text-white">
          <span className={row.next.dueAt < new Date() ? "text-warn" : undefined}>
            {dateTimeLabel(row.next.dueAt)}{row.next.dueAt < new Date() && " (atrasado)"}
          </span>
          {" · "}{channelLabel(row.next.channel)} · {row.next.text}
        </p>
      ) : <p className={row.missingNext ? "text-warn" : undefined}>{row.missingNext ? "Sem próximo passo" : "Sem contato marcado"}</p>)}
      <p className="break-words">
        {funnels && `${row.openOpportunities} oportunidade${row.openOpportunities === 1 ? "" : "s"} aberta${row.openOpportunities === 1 ? "" : "s"} · `}
        Responsável: {row.ownerName ?? "ninguém"}
      </p>
    </div>
  );
}
