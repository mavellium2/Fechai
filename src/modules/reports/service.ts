import { birthdayResults, type BirthdayResults } from "./birthday-results";
import { activeCrm } from "@/modules/crm/lead-scope";
import { CONTACT_CONTEXT_LABEL, PATIENT_CONTEXTS, summarizeContactContexts, type ContactContext, type ContactContextSummary, type ContextBooking } from "./contact-context";
import { loadConversationStarts } from "./contact-context-store";
import { contextEventMessageId } from "@/modules/report-events/message-purpose";
import { loadAutomatedSendEvents } from "./automated-sends";
import { type MonthlyAssumptions } from "./monthly-config";
import { isAgentEvaluation, periodAssumptions } from "./monthly-assumptions";
import { prisma } from "@/lib/prisma";
import { dateLabel } from "@/lib/format";
import { monthEnd, priceOn, priceOverMonths } from "@/modules/billing/price";
import { planOf } from "@/modules/billing/plans";
import { partsInZone, zonedTimeToUtc } from "@/lib/time";
import { attendanceOf } from "@/modules/scheduling/dimensions";
import { appointmentWhereForUnits, conversationWhereForUnits, leadWhereForUnits, type UnitScope } from "@/modules/units/units";
import {
  costPerLeadCents as costPerLeadManual,
  reasonLabel,
} from "@/modules/agent-engine/disqualify";
import { engagedLead } from "@/modules/contacts/imported";

/**
 * Fuso do painel para todo agrupamento por dia/hora/mês de /relatorios. Sem
 * isto os buckets usavam hora do servidor — em produção (UTC) "hoje" começava
 * às 21h da véspera em Brasília. Mesmo fuso de `src/lib/format.ts`.
 */
const PANEL_TIME_ZONE = "America/Sao_Paulo";

export type TenantReport = {
  conversations: number;
  leads: number;
  hotLeads: number;
  scheduled: number;
  needsHuman: number;
  followUpsSent: number;
  responseRate: number; // 0..1 — conversas em que o lead respondeu ao menos 1x após o início
};

/**
 * Métricas do tenant. Sempre filtrado por tenantId — e por `isTest: false`.
 *
 * O chat de teste criava lead e conversa como qualquer canal, então três
 * mensagens experimentando a persona viravam "1 lead, 1 conversa" no relatório
 * que a pessoa usa para decidir se o produto está funcionando.
 */
export async function computeTenantReport(tenantId: string): Promise<TenantReport> {
  const [conversations, leads, hotLeads, scheduled, needsHuman, followUpsSent, userMsgGroups] =
    await Promise.all([
      prisma.conversation.count({ where: { tenantId, isTest: false } }),
      prisma.lead.count({ where: { tenantId, isTest: false, AND: [engagedLead] } }),
      prisma.lead.count({ where: { tenantId, isTest: false, status: "hot" } }),
      prisma.lead.count({ where: { tenantId, isTest: false, status: "scheduled" } }),
      prisma.conversation.count({ where: { tenantId, isTest: false, needsHuman: true } }),
      prisma.conversation.count({
        where: { tenantId, isTest: false, followUpSentAt: { not: null } },
      }),
      // mensagens do lead agrupadas por conversa → "engajada" = 2+ mensagens dele
      prisma.message.groupBy({
        by: ["conversationId"],
        where: { role: "user", conversation: { tenantId, isTest: false } },
        _count: { _all: true },
      }),
    ]);

  const engaged = userMsgGroups.filter((g) => g._count._all >= 2).length;
  const responseRate = conversations > 0 ? engaged / conversations : 0;

  return { conversations, leads, hotLeads, scheduled, needsHuman, followUpsSent, responseRate };
}

export type HomeSummary = {
  days: number;
  /** Conversas com atividade no período (Conversation não tem `createdAt`). */
  activeConversations: number;
  newLeads: number;
  hotLeads: number;
  needsHuman: number;
  /** Variação contra a janela imediatamente anterior, do mesmo tamanho. */
  deltaConversations: number;
  deltaLeads: number;
  /** Uma posição por dia do período, da mais antiga para a mais recente. */
  inboundByDay: { day: Date; count: number }[];
};

const DAY_MS = 86_400_000;

/** Meia-noite (fuso do painel) do dia que contém `d`, como instante UTC. */
function startOfDay(d: Date) {
  const p = partsInZone(d, PANEL_TIME_ZONE);
  return zonedTimeToUtc(p.year, p.month, p.day, 0, 0, PANEL_TIME_ZONE);
}

/**
 * Resumo do período para a home.
 *
 * `computeTenantReport` responde "desde o início da conta", que é o que
 * /relatorios precisa — mas não responde a pergunta de quem abre o painel de
 * manhã ("como foi desde ontem?"). Daí uma função separada, com janela e
 * comparação contra o período anterior.
 */
export async function computeHomeSummary(tenantId: string, days: number): Promise<HomeSummary> {
  const now = new Date();
  const since = new Date(startOfDay(now).getTime() - (days - 1) * DAY_MS);
  const prevSince = new Date(since.getTime() - days * DAY_MS);

  const [activeConversations, prevConversations, newLeads, prevLeads, hotLeads, needsHuman, inbound] =
    await Promise.all([
      prisma.conversation.count({ where: { tenantId, isTest: false, updatedAt: { gte: since } } }),
      prisma.conversation.count({
        where: { tenantId, isTest: false, updatedAt: { gte: prevSince, lt: since } },
      }),
      prisma.lead.count({ where: { tenantId, isTest: false, createdAt: { gte: since }, AND: [engagedLead] } }),
      prisma.lead.count({
        where: { tenantId, isTest: false, createdAt: { gte: prevSince, lt: since }, AND: [engagedLead] },
      }),
      prisma.lead.count({ where: { tenantId, isTest: false, status: "hot" } }),
      prisma.conversation.count({ where: { tenantId, isTest: false, needsHuman: true } }),
      // Agrupar por dia no banco exigiria SQL cru (`date_trunc`) e amarraria o
      // relatório ao Postgres. Na janela máxima daqui (30 dias de mensagens de
      // uma conta), trazer só os timestamps e contar em memória é barato.
      prisma.message.findMany({
        where: {
          role: "user",
          createdAt: { gte: since },
          conversation: { tenantId, isTest: false },
        },
        select: { createdAt: true },
      }),
    ]);

  const buckets = new Map<number, number>();
  for (let i = 0; i < days; i++) {
    buckets.set(since.getTime() + i * DAY_MS, 0);
  }
  for (const m of inbound) {
    const key = startOfDay(m.createdAt).getTime();
    if (buckets.has(key)) buckets.set(key, (buckets.get(key) ?? 0) + 1);
  }

  return {
    days,
    activeConversations,
    newLeads,
    hotLeads,
    needsHuman,
    deltaConversations: activeConversations - prevConversations,
    deltaLeads: newLeads - prevLeads,
    inboundByDay: [...buckets].map(([time, count]) => ({ day: new Date(time), count })),
  };
}

// ── Relatório por período (gráficos + deltas) ─────────────────────────────────

export type PeriodKey = "hoje" | "7" | "30" | "mes" | "ano" | "tudo";

export type BucketUnit = "hora" | "dia" | "mes";

/** Janela resolvida a partir do filtro da URL (`?periodo=` ou `?de=&ate=`). */
export type ReportRange = {
  /** null = desde o início da conta. */
  from: Date | null;
  to: Date;
  /** Texto para a descrição da página ("nos últimos 30 dias"). */
  label: string;
  /** Granularidade dos gráficos: hoje vira hora; janelas curtas, dia; longas, mês. */
  bucket: BucketUnit;
  /** Janela imediatamente anterior, do mesmo tamanho — para os deltas. */
  prevFrom: Date | null;
  prevTo: Date | null;
};

/** Uma coluna do gráfico de fluxo: mensagens recebidas × enviadas. */
export type FlowPoint = { key: string; label: string; inbound: number; outbound: number };

/** Uma coluna do gráfico de resultados: leads novos × agendamentos. */
export type ResultPoint = { key: string; label: string; leads: number; appts: number };

/**
 * Uma coluna de uma comparação IA × humano: contatos atendidos só pela IA
 * contra os que precisaram de um humano (`attendance`), ou agendamentos
 * fechados pela IA contra os marcados manualmente (`closed`).
 */
export type AiHumanPoint = { key: string; label: string; ai: number; human: number };
/**
 * Atendimento das conversas que o paciente iniciou, na data da chegada:
 * `ai` = só IA; `human` = `aiAndHuman` + `humanOnly`.
 */
export type AttendancePoint = AiHumanPoint & { aiAndHuman: number; humanOnly: number };

/**
 * Por que "leads novos" e "contatos atendidos" não batem: são bases diferentes.
 * Leads novos = cadastros criados no período (inclusive por lembrete, disparo,
 * abordagem ou importação); atendidos = quem escreveu e recebeu resposta,
 * inclusive cadastros antigos. Fecha nas duas pontas:
 * `newAttended + existingAttended = attended` e
 * `newAttended + unanswered + noReply + noMessages = newLeads`.
 */
export type LeadContactReconciliation = {
  newLeads: number;
  attended: number;
  /** Leads novos que escreveram e foram respondidos no período. */
  newAttended: number;
  /** Atendidos cujo cadastro é anterior ao período (retornos da base). */
  existingAttended: number;
  /** Lead novo que escreveu e não recebeu resposta no período. */
  unanswered: number;
  /** Lead novo que só recebeu mensagem nossa (abordagem, lembrete, disparo) e não respondeu. */
  noReply: number;
  /** Lead novo sem mensagem no período (cadastro manual, importação, histórico). */
  noMessages: number;
  /** Leads novos com mensagem no período, pelo início da atividade (mesmos grupos de contexto). */
  byContext: { key: ContactContext; label: string; leads: number; attended: number }[];
};

export type PeriodKpis = {
  attendedContacts: number;
  evaluations: number;
  conversations: number;
  leads: number;
  scheduled: number;
  inbound: number;
  outbound: number;
  responseRate: number;
  /** Estado atual, não do período (o status não tem histórico). */
  hotLeads: number;
  needsHuman: number;
  prev: {
    attendedContacts: number;
    evaluations: number;
    conversations: number;
    leads: number;
    scheduled: number;
    inbound: number;
    outbound: number;
    responseRate: number;
  } | null;
};

/** Um degrau do funil de conversão — nome + contagem, na ordem em que aparecem. */
export type FunnelStep = { name: string; count: number };

/** Uma célula do heatmap de horário de pico: dia da semana (0=dom) × hora (0-23). */
export type HeatmapCell = { weekday: number; hour: number; count: number };

/** Uma faixa de tempo até a primeira resposta, com a contagem em cada uma. */
export type ResponseTimeBucket = { label: string; ai: number; human: number };

/**
 * Uma coluna do gráfico de comparecimento, pelo horário da consulta:
 * compareceu × faltou, e quantas ninguém conferiu. Agendado ou confirmado não
 * entra em nenhuma das duas primeiras — ver `scheduling/dimensions.ts`.
 */
export type AttendanceOutcomePoint = { key: string; label: string; attended: number; noShow: number; unknown: number };

export type PeriodReport = {
  contexts: ContactContextSummary;
  /** Leads novos × contatos atendidos, com a diferença explicada. */
  leadReconciliation: LeadContactReconciliation;
  kpis: PeriodKpis;
  flow: FlowPoint[];
  results: ResultPoint[];
  byAgent: { name: string; count: number }[];
  byStatus: { status: string; count: number }[];
  /** Conversas iniciadas pelo paciente: só IA × com humano (IA + humano, só humano). */
  attendance: AttendancePoint[];
  /** Agendamentos fechados pela IA (`source: agent`) × manuais (`source: manual`), só scheduled/done. */
  closed: AiHumanPoint[];
  /** Conversas → leads engajados → leads quentes → agendados, todos CRIADOS no período. */
  funnel: FunnelStep[];
  /** Mensagens recebidas do lead, por dia da semana × hora (fuso do painel). */
  peakHours: HeatmapCell[];
  /** Tempo entre a mensagem do lead e a primeira resposta seguinte, por faixa. */
  firstResponseTime: ResponseTimeBucket[];
  /**
   * Resolução autônoma: das conversas que o paciente iniciou e foram respondidas,
   * a fração que só a IA respondeu, sem pessoa nem transbordo (`contexts.autonomy`).
   * Abordagem da equipe, campanha, lembrete e follow-up não entram na base.
   */
  autonomyRate: { current: number; previous: number | null };
  /** Follow-ups enviados no período e quantos tiveram resposta do lead depois. */
  followUpRecovery: { sent: number; recovered: number };
  /** Agendamentos concluídos × cancelados, por bucket (base: `createdAt`). */
  attendanceOutcome: AttendanceOutcomePoint[];
};

const HOUR_MS = 3_600_000;
const MONTH_LABEL = new Intl.DateTimeFormat("pt-BR", { month: "short", year: "2-digit", timeZone: PANEL_TIME_ZONE });
const DAY_LABEL = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: PANEL_TIME_ZONE });
const HOUR_LABEL = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", hourCycle: "h23", timeZone: PANEL_TIME_ZONE });

/** Início (dia 1, meia-noite) do mês do painel que contém `d`, como instante UTC. */
function startOfMonth(d: Date) {
  const p = partsInZone(d, PANEL_TIME_ZONE);
  return zonedTimeToUtc(p.year, p.month, 1, 0, 0, PANEL_TIME_ZONE);
}

function addMonths(d: Date, n: number) {
  const p = partsInZone(d, PANEL_TIME_ZONE);
  const total = p.month - 1 + n;
  const year = p.year + Math.floor(total / 12);
  const month = (((total % 12) + 12) % 12) + 1;
  return zonedTimeToUtc(year, month, 1, 0, 0, PANEL_TIME_ZONE);
}

/** "YYYY-MM-DD" da URL → meia-noite desse dia no fuso do painel, ou null se malformado. */
function parseDate(s: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  const date = zonedTimeToUtc(y, m, d, 0, 0, PANEL_TIME_ZONE);
  const p = partsInZone(date, PANEL_TIME_ZONE);
  if (p.year !== y || p.month !== m || p.day !== d) return null;
  return date;
}

function bucketUnitFor(from: Date, to: Date): BucketUnit {
  const ms = to.getTime() - from.getTime();
  if (ms <= DAY_MS) return "hora";
  if (ms <= 62 * DAY_MS) return "dia";
  return "mes";
}

/**
 * Resolve a janela a partir da querystring. `de`/`ate` (intervalo personalizado)
 * têm prioridade sobre `periodo`; sem `de`, os presets decidem.
 */
export function resolveRange(period: PeriodKey, de?: string, ate?: string): ReportRange {
  const now = new Date();

  let from: Date | null;
  let to = now;

  const customFrom = de ? parseDate(de) : null;
  const customTo = ate ? parseDate(ate) : null;
  if (customFrom) {
    from = customFrom;
    // customTo já é meia-noite (fuso do painel) do dia final; some quase um dia
    // inteiro para cobrir até 23:59:59.999 desse dia, sem repetir o cálculo de fuso.
    to = customTo ? new Date(customTo.getTime() + DAY_MS - 1) : now;
    if (to > now) to = now;
    if (from > now) from = startOfDay(now);
    if (to < from) to = from;
  } else {
    switch (period) {
      case "hoje":
        from = startOfDay(now);
        break;
      case "7":
        from = new Date(startOfDay(now).getTime() - 6 * DAY_MS);
        break;
      case "30":
        from = new Date(startOfDay(now).getTime() - 29 * DAY_MS);
        break;
      case "mes":
        from = startOfMonth(now);
        break;
      case "ano": {
        const p = partsInZone(now, PANEL_TIME_ZONE);
        from = zonedTimeToUtc(p.year, 1, 1, 0, 0, PANEL_TIME_ZONE);
        break;
      }
      case "tudo":
        from = null;
        break;
    }
  }

  const length = from ? to.getTime() - from.getTime() : 0;
  const prevTo = from ? new Date(from.getTime() - 1) : null;
  const fullMonth = from && +from === +startOfMonth(from) && +to + 1 === +addMonths(from, 1);
  const prevFrom = fullMonth && from ? addMonths(from, -1) : prevTo ? new Date(prevTo.getTime() - length) : null;

  const bucket = from ? bucketUnitFor(from, to) : "mes";

  const label = customFrom
    ? ate && customTo
      ? `de ${dateLabel(customFrom)} a ${dateLabel(customTo)}`
      : `desde ${dateLabel(customFrom)}`
    : ({
        hoje: "atividade de hoje",
        "7": "atividade nos últimos 7 dias",
        "30": "atividade nos últimos 30 dias",
        mes: "atividade neste mês",
        ano: "atividade neste ano",
        tudo: "toda a atividade desde o início da conta",
      } as const)[period];

  return { from, to, label, bucket, prevFrom, prevTo };
}

function bucketStart(ts: Date, unit: BucketUnit) {
  if (unit === "hora") {
    const p = partsInZone(ts, PANEL_TIME_ZONE);
    return zonedTimeToUtc(p.year, p.month, p.day, p.hour, 0, PANEL_TIME_ZONE);
  }
  if (unit === "dia") return startOfDay(ts);
  return startOfMonth(ts);
}

function bucketStep(current: Date, unit: BucketUnit) {
  if (unit === "hora") return new Date(current.getTime() + HOUR_MS);
  if (unit === "dia") return new Date(current.getTime() + DAY_MS);
  return addMonths(current, 1);
}

function bucketLabel(ts: Date, unit: BucketUnit) {
  if (unit === "hora") return `${HOUR_LABEL.format(ts)}h`;
  if (unit === "dia") return DAY_LABEL.format(ts);
  return MONTH_LABEL.format(ts);
}

/** Lista todos os buckets entre `from` e `to` (inclusive), em ordem. */
function listBuckets(from: Date, to: Date, unit: BucketUnit) {
  const out: { key: string; label: string }[] = [];
  let cursor = bucketStart(from, unit);
  const end = to.getTime();
  // trava de segurança: janela anormalmente longa não vira mapa de 10 mil pontos
  for (let i = 0; i < 400 && cursor.getTime() <= end; i++) {
    out.push({ key: cursor.toISOString(), label: bucketLabel(cursor, unit) });
    cursor = bucketStep(cursor, unit);
  }
  return out;
}

/** Os limites já estão em Brasília. Localize o intervalo [início, próximo)
 * sem reconstruir o fuso e a meia-noite para cada registro. */
function bucketLookup(buckets: { key: string }[], unit: BucketUnit) {
  const starts = buckets.map(b => Date.parse(b.key));
  const end = starts.length ? +bucketStep(new Date(starts[starts.length - 1]), unit) : 0;
  return (date: Date) => {
    const time = date.getTime();
    if (time >= end || time < starts[0]) return "";
    let left = 0, right = starts.length;
    while (left < right) {
      const mid = (left + right) >>> 1;
      if (starts[mid] <= time) left = mid + 1;
      else right = mid;
    }
    return buckets[left - 1]?.key ?? "";
  };
}

type WindowMessage = { id: string; conversationId: string; role: string; sentBy: string | null; createdAt: Date; whatsappMessageId: string | null };

/** Consulta sem conversa ligada se atribui à conversa do lead, como na coorte do mensal. */
function bookingsOf(rows: readonly { id: string; conversationId: string | null; createdAt: Date; lead?: { conversation: { id: string } | null } | null }[]): ContextBooking[] {
  return rows.map((a) => ({ id: a.id, createdAt: a.createdAt, conversationId: a.conversationId ?? a.lead?.conversation?.id ?? null }));
}
type WindowEvent = { conversationId: string; kind: string; createdAt: Date; dedupKey: string | null };

/**
 * Atendimento e iniciativa da janela numa passada só. Os mesmos envios
 * automáticos (finalidade registrada ou id da operação) saem das respostas nos
 * dois lados, então só IA + transferidas = atendidos = soma dos contextos.
 */
async function classifyWindow(tenantId: string, from: Date | null, toExcl: Date, messages: readonly WindowMessage[],
  rawEvents: readonly WindowEvent[], bookings: readonly ContextBooking[]) {
  const recorded = rawEvents.map((e) => ({ conversationId: e.conversationId, kind: e.kind, createdAt: e.createdAt,
    messageId: contextEventMessageId(e.kind, e.dedupKey ?? "") }));
  const byConversation = new Map<string, WindowMessage[]>();
  const active = new Set<string>();
  for (const m of messages) {
    if (m.role === "user") active.add(m.conversationId);
    const rows = byConversation.get(m.conversationId) ?? [];
    rows.push(m); byConversation.set(m.conversationId, rows);
  }
  const [sends, starts] = await Promise.all([
    loadAutomatedSendEvents(tenantId, messages, from, toExcl),
    // Em "tudo" as mensagens já vêm desde o início, ordenadas por data e id.
    from ? loadConversationStarts(tenantId, [...byConversation.keys()], toExcl, from) : null,
  ]);
  const events = [...recorded, ...sends];
  const { summary, records } = summarizeContactContexts({ start: from, end: toExcl,
    conversations: [...byConversation].map(([id, messages]) => ({ id, messages, firstMessage: starts ? starts.get(id) : messages[0] })), bookings, events });
  // O classificador já descartou disparos e lembretes ao apurar as respostas.
  const attended = new Set(records.filter(r => r.attended).map(r => r.conversationId));
  const activity = { active, attended, responseRate: active.size ? attended.size / active.size : 0 };
  return { activity, contexts: summary, records };
}

/**
 * KPI + séries do período. Consultas semelhantes às da home, mas com janela
 * configurável e agregação por bucket em memória (mesmo custo da sparkline,
 * ainda barato na escala de uma conta).
 */
export async function computePeriodReport(tenantId: string, range: ReportRange, options: {
  assumptions?: MonthlyAssumptions;
  agentIds?: string[];
  /** SEG-07: só as unidades do recorte (conversas pelo número, consultas pela unidade). */
  units?: Pick<UnitScope, "ids" | "primaryId">;
} = {}): Promise<PeriodReport> {
  const { from, to, bucket, prevFrom, prevTo } = range;
  const toExcl = new Date(to.getTime() + 1);
  const prevLt = prevTo ? new Date(prevTo.getTime() + 1) : undefined;
  const agentScope = options.agentIds?.length ? { agentId: { in: options.agentIds } } : {};
  const unitLeads = options.units ? leadWhereForUnits(options.units) : {};
  const unitConversations = options.units ? conversationWhereForUnits(options.units) : {};
  const unitAppointments = options.units ? appointmentWhereForUnits(options.units) : {};
  const leadScope = { tenantId, isTest: false, ...(options.agentIds?.length ? { conversation: { ...agentScope, isTest: false } } : {}), AND: [unitLeads, engagedLead] };
  const conversationScope = { tenantId, isTest: false, lead: { isTest: false }, ...agentScope, AND: [unitConversations] };
  // Competência inteira: as premissas do mensal, inclusive as herdadas do último mês revisado.
  const config = options.assumptions ?? await periodAssumptions(tenantId, from, toExcl);
  const isEvaluation = (a: { source: string; agentId: string | null; kind: string | null; serviceType: string | null }) => isAgentEvaluation(a, config);
  // Mesmo recorte de agendamentos do mensal: não cancelado, lead real e conversa
  // real quando existe (a consulta sem conversa se liga ao contato pelo lead).
  const appointmentScope = { tenantId, ...agentScope, status: { not: "canceled" },
    lead: { isTest: false }, OR: [{ conversationId: null }, { conversation: { isTest: false } }], AND: [unitAppointments] };

  const [
    leadRows,
    apptRows,
    agentGroups,
    hotLeads,
    needsHuman,
    pastAppts,
    orderedMsgs,
    followUpConvos,
    handoffEvents,
  ] = await Promise.all([
    prisma.lead.findMany({
      where: { ...leadScope, createdAt: { gte: from ?? undefined, lt: toExcl } },
      select: { createdAt: true, status: true, conversation: { select: { id: true } } },
    }),
    prisma.appointment.findMany({
      where: { ...appointmentScope, createdAt: { gte: from ?? undefined, lt: toExcl } },
      select: { id: true, conversationId: true, createdAt: true, source: true, agentId: true, kind: true, serviceType: true,
        lead: { select: { conversation: { select: { id: true } } } } },
    }),
    prisma.conversation.groupBy({
      by: ["agentId"],
      where: { ...conversationScope, messages: { some: { role: "user", createdAt: { gte: from ?? undefined, lt: toExcl } } } },
      _count: { _all: true },
    }),

    prisma.lead.count({ where: { ...leadScope, status: "hot" } }),
    prisma.conversation.count({ where: { ...conversationScope, needsHuman: true } }),
    // Comparecimento: consultas de pé cujo HORÁRIO já passou dentro do
    // período, pelo que alguém marcou. Antes era concluído × cancelado pela
    // data de criação — cancelar não é faltar, e "concluído" não dizia se veio.
    prisma.appointment.findMany({
      where: { ...appointmentScope, startsAt: { gte: from ?? undefined, lt: new Date(Math.min(toExcl.getTime(), Date.now())) } },
      select: { startsAt: true, status: true, attendance: true },
    }),

    // Primeira mensagem do lead e primeira resposta de cada conversa tocada no
    // período — base do "tempo até a primeira resposta". Ordenado para achar o
    // par (1ª pergunta, 1ª resposta seguinte) em memória, sem N+1 por conversa.
    prisma.message.findMany({
      where: {
        role: { in: ["user", "assistant"] },
        createdAt: { gte: from ?? undefined, lt: toExcl },
        conversation: conversationScope,
      },
      // `whatsappMessageId` só para reconhecer lembrete/disparo pelo id da operação.
      select: { id: true, conversationId: true, role: true, sentBy: true, createdAt: true, whatsappMessageId: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
    // Conversas com follow-up enviado no período — base da "recuperação por follow-up".
    prisma.conversation.findMany({
      where: { ...conversationScope, followUpSentAt: { gte: from ?? undefined, lt: toExcl } },
      select: { id: true, followUpSentAt: true },
    }),
    prisma.reportEvent.findMany({ where: { tenantId, createdAt: { gte: from ?? undefined, lt: toExcl }, conversation: conversationScope }, select: { conversationId: true, kind: true, createdAt: true, dedupKey: true } }),
  ]);

  const messages = orderedMsgs;
  const evaluations = apptRows.filter(isEvaluation);

  const leads = leadRows.length;
  const scheduled = apptRows.length;
  const closedAppts = apptRows;
  const inboundCounts = new Map<string, number>();
  for (const message of messages) if (message.role === "user") inboundCounts.set(message.conversationId, (inboundCounts.get(message.conversationId) ?? 0) + 1);
  const engagedInPeriod = [...inboundCounts.values()].filter((count) => count >= 2).length;

  // ── período anterior (mesma janela de tempo imediatamente antes) ───────────
  async function previousPeriod(prevFrom: Date, prevLt: Date) {
    const [prevLeads, prevAppointments, prevMessages, prevHandoffs] = await Promise.all([
      prisma.lead.count({
        where: { ...leadScope, createdAt: { gte: prevFrom, lt: prevLt } },
      }),
      prisma.appointment.findMany({
        where: { ...appointmentScope, createdAt: { gte: prevFrom, lt: prevLt } },
        select: { id: true, conversationId: true, createdAt: true, source: true, agentId: true, kind: true, serviceType: true,
          lead: { select: { conversation: { select: { id: true } } } } },
      }),
      prisma.message.findMany({
        where: { role: { in: ["user", "assistant"] }, createdAt: { gte: prevFrom, lt: prevLt },
          conversation: conversationScope },
        select: { id: true, conversationId: true, role: true, sentBy: true, createdAt: true, whatsappMessageId: true },
      }),
      prisma.reportEvent.findMany({ where: { tenantId, createdAt: { gte: prevFrom, lt: prevLt }, conversation: conversationScope }, select: { conversationId: true, kind: true, createdAt: true, dedupKey: true } }),
    ]);
    // Mesma regra do período atual: comparar autonomia de bases diferentes inventaria uma variação.
    const prevEvaluations = prevAppointments.filter(isEvaluation);
    const { activity, contexts: previousContexts } = await classifyWindow(tenantId, prevFrom, prevLt, prevMessages, prevHandoffs, bookingsOf(prevEvaluations));
    const previousAutonomy = previousContexts.autonomy?.percent == null ? null : previousContexts.autonomy.percent / 100;
    const prev = {
      attendedContacts: activity.attended.size,
      evaluations: prevEvaluations.length,
      conversations: activity.active.size,
      leads: prevLeads,
      scheduled: prevAppointments.length,
      inbound: prevMessages.filter((m) => m.role === "user").length,
      outbound: prevMessages.filter((m) => m.role === "assistant").length,
      responseRate: activity.responseRate,
    };
    return { prev, previousAutonomy };
  }

  const [{ activity, contexts, records }, { prev, previousAutonomy }] = await Promise.all([
    classifyWindow(tenantId, from, toExcl, messages, handoffEvents, bookingsOf(evaluations)),
    prevFrom && prevLt ? previousPeriod(prevFrom, prevLt) : { prev: null, previousAutonomy: null },
  ]);
  const conversations = activity.active.size;

  // ── agregação por bucket ───────────────────────────────────────────────────
  // O cadastro e a agenda podem anteceder a primeira mensagem (ou não haver nenhuma).
  let first = from ?? to;
  if (!from) {
    if (messages.length && messages[0].createdAt < first) first = messages[0].createdAt;
    for (const lead of leadRows) if (lead.createdAt < first) first = lead.createdAt;
    for (const appt of apptRows) if (appt.createdAt < first) first = appt.createdAt;
    for (const appt of pastAppts) if (appt.startsAt < first) first = appt.startsAt;
  }
  const buckets = listBuckets(first, to, bucket);

  const keyAt = bucketLookup(buckets, bucket);
  const flowMap = new Map(buckets.map((b) => [b.key, { inbound: 0, outbound: 0 }]));
  for (const m of messages) {
    const slot = flowMap.get(keyAt(m.createdAt));
    if (!slot) continue;
    if (m.role === "user") slot.inbound++;
    else slot.outbound++;
  }

  const statuses = new Map<string, number>();
  const resultsMap = new Map(buckets.map((b) => [b.key, { leads: 0, appts: 0 }]));
  for (const l of leadRows) {
    statuses.set(l.status, (statuses.get(l.status) ?? 0) + 1);
    const slot = resultsMap.get(keyAt(l.createdAt));
    if (slot) slot.leads++;
  }
  for (const a of apptRows) {
    const slot = resultsMap.get(keyAt(a.createdAt));
    if (slot) slot.appts++;
  }

  const flow: FlowPoint[] = buckets.map((b) => ({ ...b, ...flowMap.get(b.key)! }));
  const results: ResultPoint[] = buckets.map((b) => ({ ...b, ...resultsMap.get(b.key)! }));

  // ── comparações IA × humano ────────────────────────────────────────────────
  // Só conversas que o paciente iniciou, uma por período, na data da chegada
  // (mesma base da resolução autônoma). Abordagem da equipe não é "precisou de
  // humano": a conversa já nasceu humana. Resposta humana ou transferência
  // registrada em qualquer dia do período retira o contato de só IA.
  const attendanceMap = new Map(buckets.map((b) => [b.key, { ai: 0, human: 0, aiAndHuman: 0, humanOnly: 0 }]));
  for (const record of records) {
    if (!record.resolution || !PATIENT_CONTEXTS.includes(record.context)) continue;
    const slot = attendanceMap.get(keyAt(new Date(record.firstAt)));
    if (!slot) continue;
    if (record.resolution === "ai_only") slot.ai++;
    else {
      slot.human++;
      if (record.resolution === "ai_and_human") slot.aiAndHuman++;
      else slot.humanOnly++;
    }
  }
  const attendance: AttendancePoint[] = buckets.map((b) => ({ ...b, ...attendanceMap.get(b.key)! }));

  const closedMap = new Map(buckets.map((b) => [b.key, { ai: 0, human: 0 }]));
  for (const a of closedAppts) {
    const slot = closedMap.get(keyAt(a.createdAt));
    if (!slot) continue;
    if (a.source === "agent") slot.ai++;
    else slot.human++;
  }
  const closed: AiHumanPoint[] = buckets.map((b) => ({ ...b, ...closedMap.get(b.key)! }));

  // ── comparecimento: compareceu × faltou × não verificado, pelo horário ────
  const outcomeMap = new Map(buckets.map((b) => [b.key, { attended: 0, noShow: 0, unknown: 0 }]));
  for (const a of pastAppts) {
    const slot = outcomeMap.get(keyAt(a.startsAt));
    if (!slot) continue;
    const attendance = attendanceOf(a);
    if (attendance === "attended") slot.attended++;
    else if (attendance === "no_show") slot.noShow++;
    else slot.unknown++;
  }
  const attendanceOutcome: AttendanceOutcomePoint[] = buckets.map((b) => ({ ...b, ...outcomeMap.get(b.key)! }));

  // ── funil de conversão (estado ATUAL de quem entrou no período — não há
  // histórico de transição de status, então "quente"/"agendado" são o status
  // de hoje dos leads criados na janela, não uma velocidade de funil) ────────
  const scheduledInPeriod = results.reduce((s, p) => s + p.appts, 0);
  const funnel: FunnelStep[] = [
    { name: "Conversas", count: conversations },
    { name: "Leads engajados", count: engagedInPeriod },
    { name: "Leads quentes", count: statuses.get("hot") ?? 0 },
    { name: "Agendados", count: scheduledInPeriod },
  ];

  // ── horários de pico: mensagens do lead por dia da semana × hora ──────────
  // Todas as mensagens da mesma hora UTC compartilham hora e dia em Brasília.
  const heatFormatter = new Intl.DateTimeFormat("en-US", {
    timeZone: PANEL_TIME_ZONE, weekday: "short", hour: "2-digit", hourCycle: "h23",
  });
  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  let lastHour: number | undefined;
  let heatKey = "";
  const heatCounts = new Map<string, number>();
  for (const m of messages) {
    if (m.role !== "user") continue;
    const hour = Math.floor(+m.createdAt / HOUR_MS);
    if (hour !== lastHour) {
      const parts = heatFormatter.formatToParts(m.createdAt);
      const weekday = weekdays.indexOf(parts.find(p => p.type === "weekday")!.value);
      heatKey = `${weekday}-${Number(parts.find(p => p.type === "hour")!.value)}`;
      lastHour = hour;
    }
    heatCounts.set(heatKey, (heatCounts.get(heatKey) ?? 0) + 1);
  }
  const peakHours: HeatmapCell[] = [];
  for (let weekday = 0; weekday < 7; weekday++) {
    for (let hour = 0; hour < 24; hour++) {
      peakHours.push({ weekday, hour, count: heatCounts.get(`${weekday}-${hour}`) ?? 0 });
    }
  }

  // ── tempo até a primeira resposta (por conversa, o par 1ª pergunta → 1ª
  // resposta seguinte; `orderedMsgs` já chega ordenado por createdAt) ───────
  const RESPONSE_BUCKETS = [
    { label: "<1min", maxMs: 60_000 },
    { label: "1-5min", maxMs: 5 * 60_000 },
    { label: "5-30min", maxMs: 30 * 60_000 },
    { label: "30min-2h", maxMs: 2 * HOUR_MS },
    { label: "+2h", maxMs: Infinity },
  ];
  const firstResponseCounts = RESPONSE_BUCKETS.map((b) => ({ label: b.label, ai: 0, human: 0 }));
  const pendingQuestion = new Map<string, Date>();
  const answeredConversations = new Set<string>();
  for (const m of orderedMsgs) {
    if (m.role === "user") {
      if (!pendingQuestion.has(m.conversationId) && !answeredConversations.has(m.conversationId)) {
        pendingQuestion.set(m.conversationId, m.createdAt);
      }
      continue;
    }
    const askedAt = pendingQuestion.get(m.conversationId);
    if (!askedAt || answeredConversations.has(m.conversationId) || (m.sentBy !== "agent" && m.sentBy !== "human")) continue;
    const elapsedMs = m.createdAt.getTime() - askedAt.getTime();
    const idx = RESPONSE_BUCKETS.findIndex((b) => elapsedMs <= b.maxMs);
    const slot = firstResponseCounts[idx === -1 ? RESPONSE_BUCKETS.length - 1 : idx];
    if (m.sentBy === "human") slot.human++;
    else slot.ai++;
    answeredConversations.add(m.conversationId);
    pendingQuestion.delete(m.conversationId);
  }
  const firstResponseTime: ResponseTimeBucket[] = firstResponseCounts;

  // ── resolução autônoma: das conversas iniciadas pelo paciente e
  // respondidas, a fração só com a IA (mesma base de `attendance`) ──────────
  const currentAutonomy = (contexts.autonomy?.percent ?? 0) / 100;

  // ── leads novos × contatos atendidos: a diferença, explicada ─────────────
  const recordById = new Map(records.map((r) => [r.conversationId, r]));
  const newConversationIds = new Set(leadRows.flatMap((l) => l.conversation ? [l.conversation.id] : []));
  const leadReconciliation: LeadContactReconciliation = {
    newLeads: leads, attended: activity.attended.size, newAttended: 0, existingAttended: 0, unanswered: 0, noReply: 0,
    noMessages: leads - newConversationIds.size, byContext: [],
  };
  const newByContext = new Map<ContactContext, { leads: number; attended: number }>();
  for (const id of newConversationIds) {
    const record = recordById.get(id);
    if (!record) { leadReconciliation.noMessages++; continue; }
    const group = newByContext.get(record.context) ?? { leads: 0, attended: 0 };
    group.leads++;
    if (activity.attended.has(id)) { leadReconciliation.newAttended++; group.attended++; }
    else if (activity.active.has(id)) leadReconciliation.unanswered++;
    else leadReconciliation.noReply++;
    newByContext.set(record.context, group);
  }
  leadReconciliation.existingAttended = leadReconciliation.attended - leadReconciliation.newAttended;
  leadReconciliation.byContext = (Object.keys(CONTACT_CONTEXT_LABEL) as ContactContext[])
    .flatMap((key) => newByContext.has(key) ? [{ key, label: CONTACT_CONTEXT_LABEL[key], ...newByContext.get(key)! }] : []);

  // ── recuperação por follow-up: dos enviados no período, quantos tiveram
  // resposta do lead depois do envio (mesma janela — consistente com o resto
  // do relatório, que não olha além do período selecionado) ─────────────────
  const followUpAt = new Map(followUpConvos.map((c) => [c.id, c.followUpSentAt!]));
  const recoveredConvos = new Set<string>();
  for (const m of orderedMsgs) {
    if (m.role !== "user") continue;
    const sentAt = followUpAt.get(m.conversationId);
    if (sentAt && m.createdAt > sentAt) recoveredConvos.add(m.conversationId);
  }
  const followUpRecovery = { sent: followUpConvos.length, recovered: recoveredConvos.size };

  // ── distribuições ──────────────────────────────────────────────────────────
  const agentIds = agentGroups.map((g) => g.agentId).filter(Boolean) as string[];
  const agents = agentIds.length
    ? await prisma.agent.findMany({ where: { tenantId, id: { in: agentIds } }, select: { id: true, name: true } })
    : [];
  const nameById = new Map(agents.map((a) => [a.id, a.name]));
  const byAgent = agentGroups
    .map((g) => ({
      name: g.agentId ? (nameById.get(g.agentId) ?? "Agente removido") : "Sem agente",
      count: g._count._all,
    }))
    .sort((a, b) => b.count - a.count);
  const byStatus = Array.from(statuses, ([status, count]) => ({ status, count }))
    .sort((a, b) => b.count - a.count);

  const inbound = flow.reduce((s, p) => s + p.inbound, 0);
  const outbound = flow.reduce((s, p) => s + p.outbound, 0);

  return {
    contexts,
    leadReconciliation,
    kpis: {
      attendedContacts: activity.attended.size,
      evaluations: evaluations.length,
      conversations,
      leads,
      scheduled,
      inbound,
      outbound,
      responseRate: activity.responseRate,
      hotLeads,
      needsHuman,
      prev,
    },
    flow,
    results,
    byAgent,
    byStatus,
    attendance,
    closed,
    funnel,
    peakHours,
    firstResponseTime,
    autonomyRate: { current: currentAutonomy, previous: previousAutonomy },
    followUpRecovery,
    attendanceOutcome,
  };
}

// ── Visão Financeira (retorno do investimento no projeto) ────────────────────

/** Um ponto do retorno acumulado × investido acumulado, um eixo só (R$). */
export type CumulativeReturnPoint = { key: string; label: string; returnCents: number; investedCents: number };

/** Retorno estimado por agente — barras horizontais. */
export type AgentReturnPoint = { name: string; returnCents: number; closedLeads: number };

/** Retorno − investido de um mês fechado (para o gráfico divergente). */
export type MonthlyReturnPoint = { key: string; label: string; netCents: number };

/** Um motivo de desqualificação com sua contagem no período. */
export type TriageReasonPoint = { reason: string; label: string; count: number };

/**
 * Triagem: o que o agente filtrou antes de chegar numa pessoa.
 *
 * `screened` é o número duro (contatos carimbados por `disqualify_lead` no
 * período). Tempo e dinheiro são DERIVADOS dele pelo custo que a clínica
 * declarou — sem custo declarado os dois vêm `null` e a UI mostra o convite
 * para definir, nunca zero (zero leria como "não economizou nada").
 */
export type TriageSummary = {
  /** Contatos desqualificados pelo agente no período. */
  screened: number;
  /** Mesma contagem na janela anterior — para o delta. */
  previousScreened: number;
  /** Quebra por motivo, maiores primeiro. */
  byReason: TriageReasonPoint[];
  /** Custo declarado em vigor no início da janela. `null` = nunca definido. */
  minutesPerLead: number | null;
  hourlyCostCents: number | null;
  /** `screened × minutesPerLead`. `null` sem custo declarado. */
  minutesSaved: number | null;
  /** `screened × custo de um atendimento`. `null` sem custo declarado. */
  savedCents: number | null;
};

export type FinancialSummary = {
  birthdays: BirthdayResults | null;
  /** Agendamentos EFETIVADOS (scheduled/done) criados no período — alinhado ao KPI "Agendamentos". */
  closedLeads: number;
  /** Meses de plano cobertos pela janela (mínimo 1; "hoje" conta 1). */
  months: number;
  /** Preço do plano atual × meses. */
  investedCents: number;
  planName: string;
  planPriceCents: number;
  /**
   * Valor por lead em vigor no início do período. `null` = o dono nunca
   * definiu. Um valor definido no MEIO de uma janela só passa a valer para as
   * janelas que começam depois. Criar uma nova vigência não altera a anterior;
   * corrigir explicitamente a linha recalcula os períodos que a usam.
   */
  valuePerLeadCents: number | null;
  /** Vigência exibida, usada somente para a correção explícita deste valor. */
  valueId: string | null;
  /** Quando o valor em uso passou a valer (exibido no hint da UI). */
  valueStartsAt: Date | null;
  /** `closedLeads × valuePerLeadCents`; `null` enquanto não há valor definido. */
  returnCents: number | null;
  /** `(retorno − investido) / investido`; `null` se investido = 0 ou sem valor. */
  roiPercent: number | null;
  /** Retorno acumulado × investido acumulado por bucket. `null` sem valor por lead definido. */
  cumulative: CumulativeReturnPoint[] | null;
  /** Retorno estimado por agente, maiores primeiro. `null` sem valor por lead definido. */
  byAgent: AgentReturnPoint[] | null;
  /** Leads fechados necessários para cobrir o investido. `null` sem valor por lead definido. */
  breakEvenLeads: number | null;
  /** Retorno − investido, um ponto por mês de calendário tocado pela janela. `null` sem valor por lead. */
  monthly: MonthlyReturnPoint[] | null;
  /** `investedCents / closedLeads`. `null` sem fechamento no período. */
  costPerLeadCents: number | null;
  /** Triagem do agente no período (contatos filtrados + economia estimada). */
  triage: TriageSummary;
};

/**
 * Retorno financeiro estimado do investimento no projeto. O "investido" é o
 * preço do plano atual × meses cobertos pela janela (o modelo não guarda
 * histórico de assinatura — o preço de hoje é a única fonte). O "retorno" é o
 * número de agendamentos do período × valor por lead. Só estimativa: o valor
 * por lead é subjetivo e o preço do plano presume o plano atual pelo período.
 */
export async function computeFinancialSummary(
  tenantId: string,
  range: ReportRange,
): Promise<FinancialSummary> {
  const toExcl = new Date(range.to.getTime() + 1);

  const [closedAppts, tenant, values, screenedLeads, previousScreened, costs] = await Promise.all([
    // Mesmo corte do gráfico "closed" do Operacional: só efetivados (scheduled/done).
    prisma.appointment.findMany({
      where: {
        tenantId,
        createdAt: { gte: range.from ?? undefined, lt: toExcl },
        status: { in: ["scheduled", "done"] },
      },
      select: { createdAt: true, agentId: true },
    }),
    prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        planKey: true, createdAt: true, priceCentsOverride: true,
        prices: { select: { priceCents: true, startsOn: true } },
        agents: {
          where: {
            tenantId, tenant: activeCrm, archived: false, enabled: true,
            birthdayReminderConfig: { path: ["enabled"], equals: true },
          },
          select: { id: true }, take: 1,
        },
      },
    }),
    prisma.tenantLeadValue.findMany({
      where: { tenantId },
      orderBy: { startsAt: "asc" },
      select: { id: true, valueCents: true, startsAt: true },
    }),
    // Triagem: contatos que o agente marcou como fora do perfil no período.
    // `isTest: false` como toda métrica de negócio — o sandbox não filtra
    // ninguém de verdade.
    prisma.lead.findMany({
      where: {
        tenantId,
        isTest: false,
        disqualifiedAt: { gte: range.from ?? undefined, lt: toExcl },
      },
      select: { disqualifiedReason: true },
    }),
    // Só a contagem da janela anterior (para o delta). `prevFrom` é null em
    // "tudo" — não existe período antes do início da conta, então o delta
    // também não existe e a contagem fica em 0.
    range.prevFrom
      ? prisma.lead.count({
          where: {
            tenantId,
            isTest: false,
            // `prevTo` é inclusivo (from − 1ms): o `lt` usa +1ms para não
            // perder um carimbo que caia exatamente no último milissegundo.
            disqualifiedAt: {
              gte: range.prevFrom,
              lt: range.prevTo ? new Date(range.prevTo.getTime() + 1) : toExcl,
            },
          },
        })
      : Promise.resolve(0),
    prisma.tenantAttendanceCost.findMany({
      where: { tenantId },
      orderBy: { startsAt: "asc" },
      select: { minutesPerLead: true, hourlyCostCents: true, startsAt: true },
    }),
  ]);
  const closedLeads = closedAppts.length;

  const plan = planOf(tenant?.planKey);
  // Meses cobrados = meses de calendário tocados pela janela, MAS nunca antes
  // da conta existir. Sem esse corte, "últimos 30 dias" numa conta de 8 dias
  // criada dia 09 toca agosto e setembro e cobra 2 meses de quem pagou 1 —
  // o "Investido" ficava maior que a fatura e o ROI, menor que a realidade.
  //
  // Mês tocado conta inteiro (não proporcional aos dias) de propósito: é o que
  // a pessoa de fato pagou. Ratear daria um ROI mais bonito do que o extrato.
  const createdAt = tenant?.createdAt ?? null;
  let anchor = range.from ?? createdAt ?? range.to;
  if (createdAt && anchor.getTime() < createdAt.getTime()) anchor = createdAt;
  const anchorParts = partsInZone(anchor, PANEL_TIME_ZONE);
  const toParts = partsInZone(range.to, PANEL_TIME_ZONE);
  // Cada mês pelo valor combinado que valia nele (`billing/price.ts`). Só o
  // dinheiro muda — cota e limites seguem no plano.
  const { months, totalCents: investedCents } = priceOverMonths(tenant ?? {}, anchorParts, toParts);

  let effective: { id: string; valueCents: number; startsAt: Date } | null = null;
  if (values.length > 0) {
    if (!range.from) {
      // "tudo": o valor mais recente (o atual) aplicado a todo o histórico.
      effective = values[values.length - 1];
    } else {
      const fromTs = range.from.getTime();
      let last = -1;
      for (let i = 0; i < values.length; i++) {
        if (values[i].startsAt.getTime() <= fromTs) last = i;
        else break;
      }
      // Sem valor em vigor no início (ex.: definido hoje, olhando "hoje"),
      // usa o primeiro existente — um lead fechado no período ainda é um lead.
      effective = last >= 0 ? values[last] : values[0];
    }
  }

  const valuePerLeadCents = effective?.valueCents ?? null;
  const returnCents = effective ? closedLeads * effective.valueCents : null;
  const roiPercent =
    returnCents !== null && investedCents > 0
      ? Math.round(((returnCents - investedCents) / investedCents) * 100)
      : null;

  // Sem valor por lead definido, nenhuma das séries abaixo é uma estimativa —
  // é um zero inventado. A UI mostra o estado vazio (chamada para definir o
  // valor), não um gráfico zerado (regra do plano, §"Caso sem valor definido").
  let cumulative: CumulativeReturnPoint[] | null = null;
  let byAgent: AgentReturnPoint[] | null = null;
  let breakEvenLeads: number | null = null;
  let monthly: MonthlyReturnPoint[] | null = null;

  if (effective) {
    const valueCents = effective.valueCents;

    // ── retorno acumulado × investido acumulado, por bucket do período ──────
    const cumFrom =
      range.from ?? closedAppts.reduce<Date | null>((a, ap) => (a && a <= ap.createdAt ? a : ap.createdAt), null) ?? range.to;
    const cumBuckets = listBuckets(cumFrom, range.to, range.bucket);
    const keyAt = bucketLookup(cumBuckets, range.bucket);
    const perBucketCount = new Map(cumBuckets.map((b) => [b.key, 0]));
    for (const ap of closedAppts) {
      const key = keyAt(ap.createdAt);
      if (perBucketCount.has(key)) perBucketCount.set(key, (perBucketCount.get(key) ?? 0) + 1);
    }
    // Investido distribuído em partes iguais pelos buckets do período — o
    // preço do plano é mensal, não por bucket, então divide o total de meses
    // proporcionalmente ao número de buckets (aproximação declarada "estimado").
    const investedPerBucket = cumBuckets.length > 0 ? investedCents / cumBuckets.length : 0;
    let runningReturn = 0;
    let runningInvested = 0;
    cumulative = cumBuckets.map((b) => {
      runningReturn += (perBucketCount.get(b.key) ?? 0) * valueCents;
      runningInvested += investedPerBucket;
      return { ...b, returnCents: runningReturn, investedCents: Math.round(runningInvested) };
    });

    // ── retorno por agente ────────────────────────────────────────────────
    const countByAgent = new Map<string | null, number>();
    for (const ap of closedAppts) {
      countByAgent.set(ap.agentId, (countByAgent.get(ap.agentId) ?? 0) + 1);
    }
    const agentIds = [...countByAgent.keys()].filter((id): id is string => id !== null);
    const agentRows = agentIds.length
      ? await prisma.agent.findMany({ where: { tenantId, id: { in: agentIds } }, select: { id: true, name: true } })
      : [];
    const agentNameById = new Map(agentRows.map((a) => [a.id, a.name]));
    byAgent = [...countByAgent.entries()]
      .map(([agentId, count]) => ({
        name: agentId ? (agentNameById.get(agentId) ?? "Agente removido") : "Sem agente",
        returnCents: count * valueCents,
        closedLeads: count,
      }))
      .sort((a, b) => b.returnCents - a.returnCents);

    // ── ponto de equilíbrio ──────────────────────────────────────────────
    breakEvenLeads = valueCents > 0 ? Math.ceil(investedCents / valueCents) : null;

    // ── retorno mês a mês (lucro/prejuízo) ──────────────────────────────
    const monthFrom = range.from ?? tenant?.createdAt ?? range.to;
    const monthBuckets = listBuckets(monthFrom, range.to, "mes");
    const monthKey = bucketLookup(monthBuckets, "mes");
    const perMonthCount = new Map(monthBuckets.map((b) => [b.key, 0]));
    for (const ap of closedAppts) {
      const key = monthKey(ap.createdAt);
      if (perMonthCount.has(key)) perMonthCount.set(key, (perMonthCount.get(key) ?? 0) + 1);
    }
    const anchorMonth = `${anchorParts.year}-${String(anchorParts.month).padStart(2, "0")}`;
    const investedIn = (month: string) => (month < anchorMonth ? 0 : priceOn(tenant ?? {}, monthEnd(month)).priceCents);
    monthly = monthBuckets.map((b) => ({
      ...b,
      netCents: Math.round((perMonthCount.get(b.key) ?? 0) * valueCents - investedIn(b.key.slice(0, 7))),
    }));
  }

  const costPerLeadCents = closedLeads > 0 ? Math.round(investedCents / closedLeads) : null;

  // ── triagem ────────────────────────────────────────────────────────────
  // Custo em vigor no início da janela, mesma regra do valor por lead: mudar o
  // custo hoje não reescreve o que já foi relatado.
  let cost: { minutesPerLead: number; hourlyCostCents: number } | null = null;
  if (costs.length > 0) {
    if (!range.from) {
      cost = costs[costs.length - 1];
    } else {
      const fromTs = range.from.getTime();
      let last = -1;
      for (let i = 0; i < costs.length; i++) {
        if (costs[i].startsAt.getTime() <= fromTs) last = i;
        else break;
      }
      // Nenhum vigente até o início da janela: usa o mais antigo, para uma
      // janela curta que começou antes do custo ser definido ainda mostrar algo.
      cost = last >= 0 ? costs[last] : costs[0];
    }
  }

  const reasonCounts = new Map<string, number>();
  for (const lead of screenedLeads) {
    const key = lead.disqualifiedReason ?? "outro";
    reasonCounts.set(key, (reasonCounts.get(key) ?? 0) + 1);
  }
  const byReason: TriageReasonPoint[] = [...reasonCounts]
    .map(([reason, count]) => ({ reason, label: reasonLabel(reason), count }))
    .sort((a, b) => b.count - a.count);

  const screened = screenedLeads.length;
  const triage: TriageSummary = {
    screened,
    previousScreened,
    byReason,
    minutesPerLead: cost?.minutesPerLead ?? null,
    hourlyCostCents: cost?.hourlyCostCents ?? null,
    minutesSaved: cost ? screened * cost.minutesPerLead : null,
    savedCents: cost ? screened * costPerLeadManual(cost) : null,
  };

  return {
    birthdays: tenant?.agents?.length
      ? await birthdayResults(tenantId, range.from, toExcl, valuePerLeadCents)
      : null,
    closedLeads,
    months,
    investedCents,
    planName: plan.name,
    planPriceCents: plan.priceCents,
    valuePerLeadCents,
    valueId: effective?.id ?? null,
    valueStartsAt: effective?.startsAt ?? null,
    returnCents,
    roiPercent,
    cumulative,
    byAgent,
    breakEvenLeads,
    monthly,
    costPerLeadCents,
    triage,
  };
}
