import type { Metadata } from "next";
import Link from "next/link";
import { MessagesSquare, Inbox } from "lucide-react";
import type { Prisma } from "@prisma/client";
import { requirePagePermission } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { ConversationsWorkspace } from "./ConversationsWorkspace";
import { ContactPanel } from "./ContactPanel";
import { contactProfileData } from "@/modules/crm/contact-profile";
import { EmptyState } from "@/components/ui/empty-state";

import { ConversationList } from "./ConversationList";
import { ContactSearchForm } from "@/components/ui/contact-search-form";
import { ConversationFilters } from "./ConversationFilters";
import { isFishAudioConfigured } from "@/modules/voice/fish";
import { ConversationThread } from "./ConversationThread";


import { SandboxDialog } from "./SandboxDialog";
import { ViewSwitch } from "./ViewSwitch";
import { parseConversationVariables, parseVariableDefinitions, withContactDefaults } from "@/modules/crm/variables";
import { listTeamMembers, memberLabel } from "@/modules/team/members";
import { conversationWhereForUnits, resolveUnitScope } from "@/modules/units/units";
import { hasPermission } from "@/lib/permissions";

export const metadata: Metadata = { title: "Conversas" };

/** Tamanho do lote. "Carregar mais" soma outro. */
const PAGE_SIZE = 30;

export default async function ConversasPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; id?: string; q?: string; agent?: string; take?: string; responsavel?: string; unidade?: string }>;
}) {
  const { tenantId, member } = await requirePagePermission("conversas:ver");
  const { status = "all", id, q = "", agent: agentId = "", take: takeParam, responsavel = "", unidade } = await searchParams;
  // SEG-07: quem atua em unidades específicas só vê as conversas dos números
  // delas; Dono e Admin podem escolher uma unidade ou ver todas.
  const units = await resolveUnitScope(tenantId, member, unidade);
  const unitId = units.selected ?? "";
  const unitScope = conversationWhereForUnits(units);

  const search = q.trim();
  // Teto no `take`: a URL é editável, e um `take=100000` viraria uma consulta
  // aberta ao banco.
  const take = Math.min(Math.max(Number(takeParam) || PAGE_SIZE, PAGE_SIZE), 300);

  // A aba "Testes" é o único lugar da tela que quer `isTest: true` — todo o
  // resto (inclusive "Todos") continua mostrando só conversas de clientes de
  // verdade, senão o chat de teste disputaria espaço com atendimento real.
  const isTestTab = status === "test";

  const leadWhere: Prisma.LeadWhereInput = {};
  if (!isTestTab && status !== "all" && status !== "needs_human") leadWhere.status = status;
  if (search) {
    leadWhere.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { phone: { contains: search } },
    ];
  }

  const where: Prisma.ConversationWhereInput = { tenantId, isTest: isTestTab, AND: [unitScope] };
  if (status === "needs_human") where.needsHuman = true;
  // SEG-11: "Minhas" e "Sem responsável" (aguardando a equipe, sem ninguém com ela).
  if (responsavel === "eu") where.assignedUserId = member.userId;
  if (responsavel === "sem") { where.assignedUserId = null; where.needsHuman = true; }
  if (agentId) where.agentId = agentId;
  if (Object.keys(leadWhere).length > 0) where.lead = leadWhere;

  const [conversations, matching, totalAll, needsHumanCount, testCount, selected, agents] = await Promise.all([
    prisma.conversation.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      // +1 revela se ainda há próxima página sem uma segunda contagem
      take: take + 1,
      include: {
        lead: { select: { name: true, phone: true } },
        agent: { select: { name: true } },
        messages: { orderBy: { createdAt: "desc" }, take: 1 },
      },
    }),
    prisma.conversation.count({ where }),
    // Contagens das abas no mesmo recorte de unidade da lista.
    prisma.conversation.count({ where: { tenantId, isTest: false, AND: [unitScope] } }),
    prisma.conversation.count({ where: { tenantId, isTest: false, needsHuman: true, AND: [unitScope] } }),
    prisma.conversation.count({ where: { tenantId, isTest: true, AND: [unitScope] } }),
    id
      ? prisma.conversation.findFirst({
          where: { id, tenantId, AND: [unitScope] },
          include: {
            lead: true,
            // `voiceId` vem junto do nome (mesma query) para o composer saber se
            // pode oferecer os botões de voz — ver `voiceReady` abaixo.
            agent: { select: { name: true, enabled: true, archived: true, voiceId: true, variableDefinitions: true } },
            messages: { orderBy: { createdAt: "asc" } },
            // A pesquisa de satisfação não é mensagem: vira um cartão na linha do tempo.
            satisfactionSurveys: {
              where: { status: { in: ["sending", "awaiting_rating", "awaiting_comment", "completed", "no_reply", "unknown"] } },
              orderBy: { sentAt: "desc" },
              take: 1,
              select: { id: true, status: true, sentAt: true, rating: true, comment: true, commentAudioUrl: true, isTest: true },
            },
            _count: { select: { messages: true } },
          },
        })
      : null,
    prisma.agent.findMany({ where: { tenantId, archived: false }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);

  const hasMore = conversations.length > take;
  const page = hasMore ? conversations.slice(0, take) : conversations;

  const params = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams({ status });
    if (search) p.set("q", search);
    if (agentId) p.set("agent", agentId);
    if (take !== PAGE_SIZE) p.set("take", String(take));
    if (responsavel) p.set("responsavel", responsavel);
    if (unitId) p.set("unidade", unitId);
    for (const [k, v] of Object.entries(extra)) {
      if (v === undefined) p.delete(k);
      else p.set(k, v);
    }
    return `/conversas?${p}`;
  };

  const emptyAccount = totalAll === 0;

  /**
   * O composer só oferece voz se ela existir de verdade: instalação com chave da
   * Fish Audio E o agente desta conversa com voz gravada.
   *
   * Conversa sem `agentId` (as antigas, e as que nasceram antes de haver mais de
   * um agente) cai no principal da conta — a mesma regra que `resolveAgent` usa
   * no envio, para a tela não prometer o que a action vai recusar.
   */
  let voiceReady = false;
  const fallbackAgent = selected && !selected.agent
    ? await prisma.agent.findFirst({
        where: { tenantId, archived: false },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
        select: { variableDefinitions: true, voiceId: true },
      })
    : null;
  if (selected && isFishAudioConfigured()) {
    if (selected.agent) {
      voiceReady = Boolean(selected.agent.voiceId);
    } else {
      voiceReady = Boolean(fallbackAgent?.voiceId);
    }
  }

  const latestSurvey = selected?.satisfactionSurveys[0];
  const detail = selected
    ? {
        data: {
          id: selected.id,
          needsHuman: selected.needsHuman,
          isTest: selected.isTest,
          agentPaused: selected.agentPaused,
          followUpSentAt: selected.followUpSentAt,
          updatedAt: selected.updatedAt,
          agent: selected.agent,
          lead: selected.lead,
          messageCount: selected._count.messages,
          summary: selected.summary,
          summaryAt: selected.summaryAt,
          summaryMsgCount: selected.summaryMsgCount,
          variableDefinitions: parseVariableDefinitions(selected.agent?.variableDefinitions ?? fallbackAgent?.variableDefinitions),
          variables: withContactDefaults(parseConversationVariables(selected.variables), selected.lead),
          profile: selected.isTest ? null : contactProfileData({ ...selected.lead, conversation: selected },
            selected.agent?.variableDefinitions ?? fallbackAgent?.variableDefinitions),
        },
        messages: selected.messages.map(({ audioUrl, ...message }) => ({ ...message, hasAudio: Boolean(audioUrl) })),
        survey: latestSurvey ? {
          id: latestSurvey.id, status: latestSurvey.status, sentAt: latestSurvey.sentAt, rating: latestSurvey.rating,
          comment: latestSurvey.comment, hasAudio: Boolean(latestSurvey.commentAudioUrl), isTest: latestSurvey.isTest,
        } : null,
      }
    : null;

  // Quem atende (CRM-07) e para quem dá para transferir: a equipe ativa cujo
  // papel atende conversas (SEG-05).
  const team = selected && !selected.isTest
    ? (await listTeamMembers(tenantId, { can: "conversas:atender" }))
        .map((member) => ({ id: member.id, name: memberLabel(member) }))
    : [];
  // SEG-08: o nome de quem escreveu cada mensagem, inclusive quem já foi
  // desativado — o histórico não perde o autor.
  const authorIds = [...new Set((selected?.messages ?? []).map((m) => m.sentByUserId).filter((v): v is string => Boolean(v)))];
  const authorRows = authorIds.length
    ? await prisma.user.findMany({ where: { tenantId, id: { in: authorIds } }, select: { id: true, name: true, email: true } })
    : [];
  const authors = Object.fromEntries(authorRows.map((row) => [row.id, memberLabel(row)]));
  const assignee = selected?.assignedUserId
    ? team.find(({ id: userId }) => userId === selected.assignedUserId)
      ?? { id: selected.assignedUserId, name: authors[selected.assignedUserId] ?? "Pessoa da equipe" }
    : null;
  const canAttend = hasPermission(member, "conversas:atender");
  const canConfigure = hasPermission(member, "agentes:configurar");

  // Campanhas do lead (card do CRM): só conversa real; teste não entra em campanha pela tela.
  const campaigns = selected && !selected.isTest ? await Promise.all([
    prisma.campaignLead.findMany({ where: { tenantId, leadId: selected.leadId }, select: { source: true, campaign: { select: { id: true, name: true } } }, orderBy: { assignedAt: "desc" }, take: 10 }),
    prisma.campaign.findMany({ where: { tenantId, archivedAt: null, OR: [{ endsAt: null }, { endsAt: { gte: new Date() } }] }, select: { id: true, name: true }, orderBy: { createdAt: "desc" }, take: 30 }),
  ]).then(([joined, available]) => ({ leadId: selected.leadId, joined: joined.map((j) => ({ ...j.campaign, source: j.source })), available })) : null;
  const appointment = selected && !selected.isTest ? await prisma.appointment.findFirst({ where: { tenantId, leadId: selected.leadId, status: "scheduled", startsAt: { gte: new Date() } }, orderBy: { startsAt: "asc" }, select: { title: true, startsAt: true } }) : null;
  return <ConversationsWorkspace selected={Boolean(id)} sidebar={<>
    <header className="conversation-list-heading"><h1>Conversas</h1>{canConfigure && <SandboxDialog />}</header>
    <div className="conversation-list-controls">
      <div className="mb-3"><ViewSwitch active="lista" /></div>
      <ContactSearchForm path="/conversas" label="Buscar conversa por nome ou telefone" query={{
        status,
        q: search,
        ...(responsavel ? { responsavel } : {}),
        ...(agentId ? { agent: agentId } : {}),
        ...(unitId ? { unidade: unitId } : {}),
      }} />
      <ConversationFilters status={status} search={search} agentId={agentId} agents={agents} responsavel={responsavel} units={units.units.map((u) => ({ id: u.id, name: u.name }))} unitId={unitId} allUnitsLabel={units.restricted ? "Minhas unidades" : "Todas as unidades"} counts={{ all: totalAll, needsHuman: needsHumanCount, test: testCount }} />
    </div>
    <div className="conversation-list-scroll">{page.length ? <ConversationList items={page.map(c => ({ id: c.id, needsHuman: c.needsHuman, agentPaused: c.agentPaused, isTest: c.isTest, updatedAt: c.updatedAt, lead: c.lead, agentName: c.agent?.name, preview: c.messages[0]?.content ?? null }))} selectedId={id} hrefFor={cid => params({ id: cid })} moreHref={hasMore ? params({ take: String(take + PAGE_SIZE) }) : null} /> : <EmptyState icon={MessagesSquare} title={emptyAccount ? "Nenhuma conversa ainda" : "Nenhuma conversa com este filtro"} description={emptyAccount ? "Quando um contato escrever, a conversa aparecerá aqui." : "Ajuste a busca ou veja todas as conversas."} action={<Link href="/conversas?status=all">Ver todas</Link>} />}</div>
    <footer className="conversation-list-footer">{status === "needs_human" ? `${matching} conversas aguardando a equipe` : `${Math.min(page.length, matching)} de ${matching} ${matching === 1 ? "conversa" : "conversas"}`}</footer>
  </>} thread={detail ? <ConversationThread conversation={detail.data} messages={detail.messages} survey={detail.survey} backHref={params({ id: undefined })} voiceReady={voiceReady} assignee={assignee} team={team} authors={authors} canAttend={canAttend} canConfigure={canConfigure} /> : <div className="conversation-empty"><EmptyState icon={Inbox} title={id ? "Conversa não encontrada" : "Escolha uma conversa"} description="Selecione um contato na lista para ler o histórico e continuar o atendimento." /></div>} contact={detail ? <ContactPanel conversation={detail.data} appointment={appointment} campaigns={campaigns} /> : <p className="agent-help">Ao abrir uma conversa, os dados do contato aparecem aqui.</p>} />;
}
