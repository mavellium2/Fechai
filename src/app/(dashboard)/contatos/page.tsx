import { CONTACT_TYPES } from "@/modules/contacts/types";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDown, ArrowUp, ArrowUpDown, UsersRound, UserPlus, MessageSquare, Plus } from "lucide-react";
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
import { contactStatus } from "@/modules/contacts/status";
import { conversationWhereForUnits, memberUnitScope } from "@/modules/units/units";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { dateTimeLabel, displayName, formatBRLWhole, phoneLabel } from "@/lib/format";
import { CONTACT_TABS, loadContactList, RECENT_DAYS, VALUE_ORDERS, type ContactListRow, type ContactTab } from "@/modules/contacts/list";
import { inVocabulary } from "@/modules/contacts/labels";
import { vocabularyOf } from "@/lib/vocabulary";
import { channelLabel } from "@/modules/contacts/next-contact";
import { SITUATION_LABELS } from "@/modules/contacts/situation";

export const metadata: Metadata = { title: "Contatos" };

const NAME_LINK = "rounded-control font-display text-sm font-semibold text-ink underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris panel:text-white";

function NewContactLink({ label = "Novo contato" }: { label?: string }) {
  return (
    <ButtonLink size="sm" variant="cta" className="text-ink" href="/contatos/novo">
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

const SITUATION_DOT = {
  lead: "bg-iris",
  patient_active: "bg-success",
  patient_inactive: "border border-neutral",
  ex_patient: "border border-neutral",
} as const;

const STATUS_DOT = { success: "bg-success", iris: "bg-iris", signal: "bg-signal", neutral: "border border-neutral" } as const;

/** Colunas fixas: cabeçalho e linhas usam o mesmo molde, então nada se desloca. */
const COLUMNS = "@4xl:grid @4xl:grid-cols-[var(--columns)] @4xl:items-center @4xl:gap-4";

type Params = { q?: string; aba?: string; passo?: string; pagina?: string; ordem?: string };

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
  const tab: ContactTab = CONTACT_TABS.find(({ key }) => key === query.aba)?.key ?? "todos";
  const withoutNext = !showCrm ? null : query.passo === "sem" ? "recent" as const : query.passo === "sem-todos" ? "all" as const : null;
  const order = VALUE_ORDERS.find((value) => value === query.ordem) ?? null;
  const filters: Params = {
    q: search, aba: tab === "todos" ? undefined : tab, passo: withoutNext ? query.passo : undefined,
    ordem: order ?? undefined,
  };

  const [list, channels, recentConvs] = await Promise.all([
    loadContactList({ tenantId, scope, search, showCrm, funnels, tab, withoutNext, page: Number(query.pagina), order }),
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

  const history = await prisma.clinicorpIntegration.findUnique({
    where: { tenantId }, select: { patientsFullAt: true, historyDoneAt: true, historyBefore: true },
  });

  // A tela mostra conexões do recorte. O canal efetivo depende do contato.
  const connected = channels.some(
    (c) => (!scope?.ids || scope.ids.includes(c.unitId ?? scope.primaryId))
      && isReadyChannel(c) && getWhatsAppProviderForInstance(c).isConfigured(),
  );

  const showOwner = showCrm || list.rows.some((row) => row.ownerName);
  const columns = ["minmax(0,1fr)", "9rem", "7rem", "7rem", "7rem", showCrm && "12rem", showOwner && "7rem", "2.25rem"].filter(Boolean).join(" ");
  // Abas de tipo sem ninguém não ocupam espaço (a aberta continua visível).
  const tabs = CONTACT_TABS.filter((item) => !("type" in item) || item.key === tab || list.tabCounts[item.key] > 0);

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
        <Alert tone="warn" className="text-ink panel:text-warn">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p>WhatsApp não conectado. Conecte para enviar mensagens.</p>
            <ButtonLink variant="action" size="sm" href="/whatsapp">
              <MessageSquare size={14} aria-hidden />
              Conectar WhatsApp
            </ButtonLink>
          </div>
        </Alert>
      )}

      {history?.patientsFullAt && !history.historyDoneAt && (
        <Alert>
          Importando o histórico antigo do Clinicorp em segundo plano
          {history.historyBefore ? `. Já lido até ${history.historyBefore.split("-").reverse().join("/")}.` : "."}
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
                    {canAttend && connected && <SendMessageDialog contact={contact} canSend />}
                  </div>
                </Card>
              );
            })}
          </div>
        </section>
      )}

      <Card className="flex min-h-0 flex-col p-0">
        <div className="space-y-3 border-b border-ink/10 p-4 panel:border-white/10">
          <ContactSearchForm path="/contatos" query={{ q: search, ...(filters.aba && { aba: filters.aba }), ...(filters.passo && { passo: filters.passo }), ...(order && { ordem: order }) }} label="Buscar contato por nome ou telefone" />
          <div className="flex flex-wrap items-center justify-between gap-3">
              <FilterTabs label="Filtrar por tipo de contato" accent="signal" active={tab}
                options={tabs.map(({ key, label }) => ({ key, label: inVocabulary(label, vocabulary), count: list.tabCounts[key] }))}
                href={(key) => listHref({ ...filters, aba: key === "todos" ? undefined : key })} />
              {showCrm && (
                <ButtonLink variant={withoutNext ? "action" : "outline"} size="sm" aria-current={withoutNext ? "true" : undefined}
                  href={listHref({ ...filters, passo: withoutNext ? undefined : "sem" })}>
                  Sem próximo passo
                  <Badge tone={list.withoutNext.recent ? "warn" : "neutral"}>{list.withoutNext.recent}</Badge>
                </ButtonLink>
              )}
            </div>
          {withoutNext && (
            <p className="text-xs text-white/60">
              {withoutNext === "recent"
                ? <>Quem teve interação nos últimos {RECENT_DAYS} dias e não tem contato marcado.{" "}
                    {list.withoutNext.all > list.withoutNext.recent && <Link href={listHref({ ...filters, passo: "sem-todos" })} className="text-signal hover:underline">Ver todos sem próximo passo ({list.withoutNext.all})</Link>}</>
                : <>Todos sem contato marcado.{" "}<Link href={listHref({ ...filters, passo: "sem" })} className="text-signal hover:underline">Só com interação recente ({list.withoutNext.recent})</Link></>}
            </p>
          )}
        </div>

        <div className="@container min-h-0 flex-1 overflow-y-auto px-2 pb-2" style={{ "--columns": columns } as React.CSSProperties}>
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
            <>
              <div className={`sticky top-0 z-20 hidden border-b border-ink/10 bg-white px-2 py-2 text-xs font-medium text-neutral panel:border-white/10 panel:bg-ink panel:text-white/55 ${COLUMNS}`}>
                <span>Nome</span>
                <span>Situação</span>
                <span>Última atividade</span>
                <SortHeader label="Já aprovou" field="aprovado" order={order} filters={filters} />
                <SortHeader label="Em aberto" field="aberto" order={order} filters={filters} />
                {showCrm && <span>Próximo passo</span>}
                {showOwner && <span>Responsável</span>}
                <span />
              </div>
              <ul className="divide-y divide-ink/5 panel:divide-white/10">
                {list.rows.map((row) => {
                  const { lead } = row;
                  const status = contactStatus(lead.status);
                  const preview = lead.conversation?.summary || lead.conversation?.messages[0]?.content;
                  // Nome digitado pela equipe vale como foi escrito.
                  const name = !lead.name ? "Sem nome" : lead.nameEditedAt ? lead.name : displayName(lead.name);
                  const contact: ContactRef = {
                    id: lead.id,
                    name: lead.name ?? "",
                    phone: lead.phone,
                    isSandbox: lead.isTest,
                  };
                  return (
                    <li
                      key={lead.id}
                      className={`relative flex flex-wrap items-center gap-x-4 gap-y-2 rounded-control px-2 py-3 transition-colors hover:bg-ink/[0.03] panel:hover:bg-white/5 ${COLUMNS}`}
                    >
                      <div className="min-w-0 basis-full">
                        <div className="flex flex-wrap items-center gap-2">
                          {/* O pseudo-elemento estende o link à linha inteira. */}
                          <Link href={`/contatos/${lead.id}`} className={`${NAME_LINK} after:absolute after:inset-0`}>
                            {name}
                          </Link>
                          {CONTACT_TYPES.filter(({ value }) => lead.types.includes(value)).map(({ value, label }) => <Badge key={value} tone="neutral">{label}</Badge>)}
                        </div>
                        <p className="mt-0.5 text-xs tabular-nums text-neutral panel:text-white/60">
                          {phoneLabel(lead.phone)}
                          {lead.whatsappName && lead.whatsappName !== lead.name && ` · no WhatsApp: ${lead.whatsappName}`}
                        </p>
                        {preview && <p className="mt-1 truncate text-xs text-neutral panel:text-white/50">{preview}</p>}
                      </div>

                      <p className="flex items-center gap-2 text-sm text-ink panel:text-white/85">
                        <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${row.noHistory ? "border border-neutral" : row.situation ? SITUATION_DOT[row.situation] : STATUS_DOT[status.tone]}`} />
                        {row.noHistory ? "Sem histórico" : row.situation ? inVocabulary(SITUATION_LABELS[row.situation], vocabulary) : status.label}
                      </p>

                      <LastActivity lead={lead} />

                      <Money label="Já aprovou" cents={row.approvedCents} />
                      <Money label="Em aberto" cents={row.openCents} />

                      {showCrm && <NextStep row={row} funnels={funnels} />}

                      {showOwner && (
                        <p className="min-w-0 truncate text-sm text-neutral panel:text-white/60">
                          <span className="@4xl:sr-only">Responsável: </span>
                          {row.ownerName ?? "—"}
                        </p>
                      )}

                      {/* Acima do link da linha, para o clique não abrir o perfil. */}
                      <div className="relative z-10 ml-auto flex justify-end gap-2">
                        {canAttend && connected && !lead.isTest && <SendMessageDialog contact={contact} canSend iconOnly />}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
        {list.pages > 1 && (
          <nav aria-label="Páginas" className="flex flex-wrap items-center justify-between gap-3 border-t border-ink/10 p-4 panel:border-white/10">
            <p className="text-xs text-neutral panel:text-white/60">
              {list.total.toLocaleString("pt-BR")} contatos · página {list.page} de {list.pages}
            </p>
            <div className="flex gap-2">
              {list.page > 1 && <ButtonLink variant="outline" size="sm" href={listHref({ ...filters, pagina: String(list.page - 1) })}>Anterior</ButtonLink>}
              {list.page < list.pages && <ButtonLink variant="outline" size="sm" href={listHref({ ...filters, pagina: String(list.page + 1) })}>Próxima</ButtonLink>}
            </div>
          </nav>
        )}
      </Card>
    </div>
  );
}

/** Ordena no servidor; clicar de novo inverte. Em tela estreita o cabeçalho some. */
function SortHeader({ label, field, order, filters }: { label: string; field: "aprovado" | "aberto"; order: string | null; filters: Params }) {
  const desc = order === field;
  const asc = order === `${field}-asc`;
  const Icon = desc ? ArrowDown : asc ? ArrowUp : ArrowUpDown;
  return (
    <Link href={listHref({ ...filters, ordem: desc ? `${field}-asc` : field })} scroll={false}
      aria-label={`Ordenar por ${label}${desc ? ", do menor para o maior" : ", do maior para o menor"}`}
      className="flex min-h-11 items-center justify-end gap-1 hover:underline">
      {label}<Icon size={12} aria-hidden />
    </Link>
  );
}

function Money({ label, cents }: { label: string; cents: number }) {
  return (
    <p className="text-sm tabular-nums text-ink panel:text-white/85 @4xl:text-right">
      <span className="text-xs text-neutral panel:text-white/50 @4xl:sr-only">{label}: </span>
      {cents ? formatBRLWhole(cents) : <span className="text-neutral panel:text-white/40">—</span>}
    </p>
  );
}

function LastActivity({ lead }: { lead: ContactListRow["lead"] }) {
  const value = lead.conversation
    ? { kind: "conversa", when: relativeTime(lead.conversation.updatedAt) }
    : lead.lastVisitAt
      ? { kind: "consulta", when: lead.lastVisitAt.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) }
      : null;
  return (
    <p className="text-sm tabular-nums text-ink panel:text-white/85">
      {value?.when ?? <span className="text-neutral panel:text-white/40">—</span>}
      {value && <span className="ml-1 text-xs text-neutral panel:text-white/50 @4xl:ml-0 @4xl:block">{value.kind}</span>}
    </p>
  );
}

/** Próximo contato e oportunidades abertas de cada linha. */
function NextStep({ row, funnels }: { row: ContactListRow; funnels: boolean }) {
  const late = row.next && row.next.dueAt < new Date();
  return (
    <div className="min-w-0 basis-full space-y-0.5 text-xs text-neutral panel:text-white/60">
      {row.next ? (
        <p className="line-clamp-2 break-words text-ink panel:text-white">
          <span className={late ? "font-medium text-danger" : undefined}>
            {dateTimeLabel(row.next.dueAt)}{late && " (atrasado)"}
          </span>
          {" · "}{channelLabel(row.next.channel)} · {row.next.text}
        </p>
      ) : <p>{row.missingNext ? "Sem próximo passo" : "Sem contato marcado"}</p>}
      {funnels && row.openOpportunities > 0 && (
        <p>{row.openOpportunities} oportunidade{row.openOpportunities === 1 ? "" : "s"} aberta{row.openOpportunities === 1 ? "" : "s"}</p>
      )}
    </div>
  );
}
