import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { appointmentWhereForUnits, leadWhereForUnits, type UnitScopeIds } from "@/modules/units/units";
import { canonicalPhone } from "@/modules/whatsapp/blocklist";
import { contactSituation, type ContactSituation } from "./situation";

/** Quem teve interação neste prazo entra no destaque de "Sem próximo passo". */
export const RECENT_DAYS = 90;

export const CONTACT_TABS = [
  { key: "todos", label: "Todos", situations: null },
  { key: "leads", label: "Leads", situations: ["lead"] },
  { key: "ativos", label: "Pacientes ativos", situations: ["patient_active"] },
  { key: "inativos", label: "Inativos", situations: ["patient_inactive", "ex_patient"] },
] as const satisfies readonly { key: string; label: string; situations: readonly ContactSituation[] | null }[];

export type ContactTab = (typeof CONTACT_TABS)[number]["key"];

export type ContactListQuery = {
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
export async function loadContactList({ tenantId, scope, search, showCrm, funnels, tab, withoutNext, now = new Date() }: ContactListQuery) {
  // Contato de teste (Sandbox) não é cliente.
  const where: Prisma.LeadWhereInput = { tenantId, isTest: false, ...(scope && leadWhereForUnits(scope)) };
  if (search) where.AND = { OR: [{ name: { contains: search, mode: "insensitive" } }, { phone: { contains: search } }] };

  const [leads, blocked] = await Promise.all([
    prisma.lead.findMany({
      where,
      orderBy: { conversation: { updatedAt: "desc" } },
      include: {
        ownerUser: { select: { name: true, email: true, tenantId: true } },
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
        opportunities: { where: { tenantId }, select: { stageChangedAt: true, stage: { select: { outcome: true, pipeline: { select: { key: true } } } } } },
        tasks: { where: { tenantId, completedAt: null }, orderBy: [{ dueAt: "asc" }, { id: "asc" }], take: 1, select: { text: true, dueAt: true, channel: true } },
      },
    }),
    showCrm ? prisma.whatsappBlockedNumber.findMany({ where: { tenantId }, select: { phone: true } }) : [],
  ]);
  const blockedPhones = new Set(blocked.map(({ phone }) => phone));
  const recentSince = now.getTime() - RECENT_DAYS * 86_400_000;

  const rows = leads.map(({ appointments, opportunities, tasks, ownerUser, ...lead }) => {
    const interactions = [lead.createdAt, lead.conversation?.messages[0]?.createdAt, appointments[0]?.startsAt]
      .map((date) => date?.getTime() ?? 0);
    const lastInteraction = Math.max(...interactions);
    const next = showCrm ? tasks[0] ?? null : null;
    const reachable = !lead.optOutAt && lead.conversation?.followUpReason !== "stop" && !lead.disqualifiedAt
      && !blockedPhones.has(canonicalPhone(lead.phone));
    const missingNext = showCrm && reachable && !next;
    return {
      lead,
      ownerName: ownerUser?.tenantId === tenantId ? ownerUser.name?.trim() || ownerUser.email : null,
      situation: funnels ? contactSituation(
        opportunities.map(({ stage }) => ({ funnel: stage.pipeline.key, outcome: stage.outcome })),
        new Date(Math.max(lastInteraction, ...opportunities.map(({ stageChangedAt }) => stageChangedAt.getTime()))),
        now,
      ) : null,
      openOpportunities: funnels ? opportunities.filter(({ stage }) => stage.outcome === "open").length : 0,
      next,
      missingNext,
      recent: lastInteraction >= recentSince,
    };
  });

  const inTab = (key: ContactTab) => {
    const situations: readonly ContactSituation[] | null = CONTACT_TABS.find((item) => item.key === key)!.situations;
    return funnels && situations ? rows.filter((row) => situations.includes(row.situation!)) : rows;
  };
  const tabbed = inTab(tab);
  const without = tabbed.filter((row) => row.missingNext);
  const recent = without.filter((row) => row.recent);
  return {
    rows: !showCrm || !withoutNext ? tabbed : withoutNext === "all" ? without : recent,
    tabCounts: Object.fromEntries(CONTACT_TABS.map(({ key }) => [key, inTab(key).length])) as Record<ContactTab, number>,
    withoutNext: { recent: recent.length, all: without.length },
  };
}

export type ContactListRow = Awaited<ReturnType<typeof loadContactList>>["rows"][number];
