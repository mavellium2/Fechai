import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { appointmentWhereForUnits, leadWhereForUnits, type UnitScopeIds } from "@/modules/units/units";
import { canonicalPhone } from "@/modules/whatsapp/blocklist";
import { contactSituation, type ContactSituation } from "./situation";
import { contactValue, type ValueQuote } from "./value";

/** Quem teve interação neste prazo entra no destaque de "Sem próximo passo". */
export const RECENT_DAYS = 90;

export const PAGE_SIZE = 50;

type Tab = { key: string; label: string; situations?: readonly ContactSituation[]; type?: string };

export const CONTACT_TABS = [
  { key: "todos", label: "Todos" },
  { key: "leads", label: "Leads", situations: ["lead"] },
  { key: "ativos", label: "Pacientes ativos", situations: ["patient_active"] },
  { key: "inativos", label: "Inativos", situations: ["patient_inactive", "ex_patient"] },
  { key: "influenciadores", label: "Influenciadores", type: "influenciador" },
  { key: "parceiros", label: "Parceiros", type: "parceiro" },
  { key: "fornecedores", label: "Fornecedores", type: "fornecedor" },
] as const satisfies readonly Tab[];

export type ContactTab = (typeof CONTACT_TABS)[number]["key"];

export const VALUE_ORDERS = ["aprovado", "aprovado-asc", "aberto", "aberto-asc"] as const;
export type ValueOrder = (typeof VALUE_ORDERS)[number];

export type ContactListQuery = {
  /** Ordena pelo valor em vez do nome. */
  order?: ValueOrder | null;
  tenantId: string;
  scope: UnitScopeIds | null | undefined;
  search: string;
  /** CRM ligado e `crm:ver`: libera o próximo contato. */
  showCrm: boolean;
  /** CRM com funis: libera situação e oportunidades. */
  funnels: boolean;
  tab: ContactTab;
  /** `recent`: sem próximo passo e com interação recente; `all`: todos sem próximo passo. */
  withoutNext: "recent" | "all" | null;
  page?: number;
  now?: Date;
};

/**
 * A lista de contatos com o que a tela mostra de cada um. A situação é
 * calculada na leitura, então os filtros e as contagens são aplicados aqui,
 * sobre o recorte da busca e das unidades.
 *
 * Sem próximo passo: nenhum contato pendente, e a pessoa pode ser procurada
 * (sem opt-out, sem bloqueio e dentro do perfil). Ex-paciente também conta.
 */
export async function loadContactList({ tenantId, scope, search, showCrm, funnels, tab, withoutNext, page = 1, now = new Date(), order = null }: ContactListQuery) {
  // Contato de teste (Sandbox) não é cliente.
  const where: Prisma.LeadWhereInput = { tenantId, isTest: false, ...(scope && leadWhereForUnits(scope)) };
  if (search) where.AND = { OR: [{ name: { contains: search, mode: "insensitive" } }, { phone: { contains: search } }] };

  const [leads, blocked, quotes] = await Promise.all([
    prisma.lead.findMany({
      where,
      include: {
        ownerUser: { select: { name: true, email: true, tenantId: true } },
        _count: { select: { clinicorpRecords: true } },
        conversation: {
          include: {
            messages: { where: { role: { in: ["user", "assistant"] } }, orderBy: { createdAt: "desc" }, take: 1 },
            agent: { select: { tenantId: true, variableDefinitions: true } },
          },
        },
        appointments: {
          where: { tenantId, startsAt: { lte: now }, ...(scope && { AND: appointmentWhereForUnits(scope) }) },
          orderBy: { startsAt: "desc" }, take: 1, select: { startsAt: true },
        },
        opportunities: { where: { tenantId }, select: { source: true, valueCents: true, openedAt: true, stageChangedAt: true, stage: { select: { outcome: true, pipeline: { select: { key: true } } } } } },
        tasks: { where: { tenantId, completedAt: null }, orderBy: [{ dueAt: "asc" }, { id: "asc" }], take: 1, select: { text: true, dueAt: true, channel: true } },
      },
    }),
    showCrm ? prisma.whatsappBlockedNumber.findMany({ where: { tenantId }, select: { phone: true } }) : [],
    // Todos os orçamentos da conta numa leitura só: a ordenação precisa deles antes de paginar.
    prisma.clinicorpRecord.findMany({
      where: { tenantId, kind: "orcamento" }, select: { leadId: true, status: true, happenedAt: true, valueCents: true, patientName: true },
    }),
  ]);
  const quotesOf = new Map<string, ValueQuote[]>();
  for (const quote of quotes) {
    const list = quotesOf.get(quote.leadId);
    if (list) list.push(quote);
    else quotesOf.set(quote.leadId, [quote]);
  }
  const blockedPhones = new Set(blocked.map(({ phone }) => phone));
  const recentSince = now.getTime() - RECENT_DAYS * 86_400_000;

  const rows = leads.map(({ appointments, opportunities, tasks, ownerUser, ...lead }) => {
    // A data da importação não é interação com a pessoa.
    const interactions = [lead.importedAt ? null : lead.createdAt, lead.conversation?.messages[0]?.createdAt, appointments[0]?.startsAt, lead.lastVisitAt]
      .map((date) => date?.getTime() ?? 0);
    const lastInteraction = Math.max(...interactions);
    const next = showCrm ? tasks[0] ?? null : null;
    const reachable = !lead.optOutAt && lead.conversation?.followUpReason !== "stop" && !lead.disqualifiedAt
      && !blockedPhones.has(canonicalPhone(lead.phone));
    const missingNext = showCrm && reachable && !next;
    const situation = contactSituation(
      opportunities.map(({ stage }) => ({ funnel: stage.pipeline.key, outcome: stage.outcome })),
      new Date(Math.max(lastInteraction, ...opportunities.map(({ stageChangedAt }) => stageChangedAt.getTime()))),
      now,
      Boolean(lead.patientAt),
    );
    const { approvedCents, openCents } = contactValue(quotesOf.get(lead.id) ?? [],
      funnels ? opportunities.map((item) => ({ ...item, outcome: item.stage.outcome })) : [], now);
    return {
      lead,
      approvedCents,
      openCents,
      ownerName: ownerUser?.tenantId === tenantId ? ownerUser.name?.trim() || ownerUser.email : null,
      /** Para as abas; o selo só aparece com funis ou para quem é paciente. */
      group: situation,
      situation: funnels || lead.patientAt ? situation : null,
      /** Veio só do cadastro do Clinicorp: nada prova que é paciente nem que quer ser. */
      noHistory: situation === "lead" && Boolean(lead.importedAt) && !lead.conversation && !appointments.length && !opportunities.length
        && !lead._count?.clinicorpRecords,
      openOpportunities: funnels ? opportunities.filter(({ stage }) => stage.outcome === "open").length : 0,
      next,
      missingNext,
      recent: lastInteraction >= recentSince,
    };
  });

  // Ordem alfabética, com os sem nome no fim.
  const collator = new Intl.Collator("pt-BR", { sensitivity: "base", numeric: true });
  rows.sort((x, y) => {
    const [first, second] = [x.lead.name?.trim(), y.lead.name?.trim()];
    if (Boolean(first) !== Boolean(second)) return first ? -1 : 1;
    return collator.compare(first || x.lead.phone, second || y.lead.phone);
  });

  if (order) {
    const key = order.startsWith("aprovado") ? "approvedCents" as const : "openCents" as const;
    const direction = order.endsWith("-asc") ? 1 : -1;
    // `sort` é estável: empates continuam em ordem alfabética.
    rows.sort((x, y) => direction * (x[key] - y[key]));
  }

  const inTab = (key: ContactTab) => {
    const { situations, type } = CONTACT_TABS.find((item) => item.key === key)! as Tab;
    if (type) return rows.filter((row) => row.lead.types?.includes(type));
    if (!situations) return rows;
    // Influenciador ou fornecedor que não é paciente não é lead.
    return rows.filter((row) => situations.includes(row.group) && !(row.group === "lead" && (row.lead.types?.length || row.noHistory)));
  };
  const tabbed = inTab(tab);
  const without = tabbed.filter((row) => row.missingNext);
  const recent = without.filter((row) => row.recent);
  const filtered = !showCrm || !withoutNext ? tabbed : withoutNext === "all" ? without : recent;
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(pages, Math.max(1, Math.floor(page) || 1));
  return {
    rows: filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE),
    total: filtered.length,
    page: current,
    pages,
    tabCounts: Object.fromEntries(CONTACT_TABS.map(({ key }) => [key, inTab(key).length])) as Record<ContactTab, number>,
    withoutNext: { recent: recent.length, all: without.length },
  };
}

export type ContactListRow = Awaited<ReturnType<typeof loadContactList>>["rows"][number];
