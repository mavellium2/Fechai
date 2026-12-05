import { prisma } from "@/lib/prisma";
import { AUDIT_EVENTS } from "@/modules/audit/events";
import { getUsageSummary } from "@/modules/billing/usage";
import { planOf } from "@/modules/billing/plans";
import { nextPrice, priceOn } from "@/modules/billing/price";
import { todayInBrazil } from "@/modules/client-profile/profile-view";
import { computePeriodReport, resolveRange } from "@/modules/reports/service";
import { attentionPoints, byPerson, summarize, type UsageEvent } from "./summary";

/** "Uso e resultados" de um cliente, para a Mavellium. Quem chama já conferiu `requireSuperadmin`. */

export const USAGE_PERIODS = [
  { value: "7", label: "7 dias" },
  { value: "30", label: "30 dias" },
  { value: "ano", label: "Este ano" },
] as const;
export type UsagePeriod = (typeof USAGE_PERIODS)[number]["value"];

/** Teto por fonte, o mais recente primeiro; a tela avisa quando bate. */
const LIMIT = 20_000;

/** Já contados pela própria origem (mensagem e movimentação), ou que não são uso. */
const SKIPPED_EVENTS = ["conversation.message_sent", "crm.stage_changed", "auth.login_failed", "auth.logout"];

export async function loadFechaiUsage(tenantId: string, period: UsagePeriod, now = new Date()) {
  const range = resolveRange(period);
  const since = range.from ?? new Date(0);
  const [tenant, users, quota, whatsapps, openQuestions, report, problems] = await Promise.all([
    prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { createdAt: true, planKey: true, status: true, trialEndsAt: true, priceCentsOverride: true, prices: { select: { priceCents: true, startsOn: true } } } }),
    // Superadmin é da plataforma: o que ele faz não é uso do cliente.
    prisma.user.findMany({ where: { tenantId, role: { not: "SUPERADMIN" } }, select: { id: true, name: true, email: true, active: true, lastSeenAt: true } }),
    getUsageSummary(tenantId),
    prisma.whatsappInstance.findMany({ where: { tenantId }, select: { status: true } }),
    prisma.knowledgeGap.count({ where: { tenantId, status: "open" } }),
    computePeriodReport(tenantId, range),
    prisma.clientEvent.findMany({ where: { tenantId, kind: "problema", resolved: false }, orderBy: { occurredOn: "desc" }, take: 5, select: { title: true } }),
  ]);
  const ids = users.map((user) => user.id);
  const page = { take: LIMIT, orderBy: { createdAt: "desc" } } as const;
  const [hits, audits, messages, moves] = await Promise.all([
    prisma.usageHit.findMany({ where: { tenantId, userId: { in: ids }, hour: { gte: since } }, take: LIMIT, orderBy: { hour: "desc" } }),
    prisma.auditLog.findMany({
      where: { tenantId, actorId: { in: ids }, impersonated: false, createdAt: { gte: since }, event: { notIn: SKIPPED_EVENTS } },
      select: { actorId: true, event: true, createdAt: true }, ...page,
    }),
    // Só o que saiu de dentro do Fechai; o celular da clínica não é acesso.
    prisma.message.findMany({
      where: { conversation: { tenantId, isTest: false }, sentByUserId: { in: ids }, sentVia: { in: ["panel", "broadcast", "resume"] }, createdAt: { gte: since } },
      select: { sentByUserId: true, createdAt: true }, ...page,
    }),
    prisma.leadTransition.findMany({ where: { tenantId, userId: { in: ids }, source: "user", createdAt: { gte: since } }, select: { userId: true, createdAt: true }, ...page }),
  ]);
  const label = (event: string) => (AUDIT_EVENTS as Record<string, { label: string }>)[event]?.label ?? event;
  const action = (userId: string, at: Date, text: string): UsageEvent => ({ userId, at, kind: "action", label: text, count: 1 });
  const events: UsageEvent[] = [
    ...hits.map((hit): UsageEvent => ({ userId: hit.userId, at: hit.hour, kind: "visit", label: hit.area, count: hit.views })),
    ...audits.map((row) => action(row.actorId!, row.createdAt, label(row.event))),
    ...messages.map((row) => action(row.sentByUserId!, row.createdAt, "Enviou mensagem a um contato")),
    ...moves.map((row) => action(row.userId!, row.createdAt, "Movimentou um lead no CRM")),
  ];

  const people = users.filter((user) => user.active).map((user) => ({ id: user.id, name: user.name?.trim() || user.email, lastSeenAt: user.lastSeenAt }));
  const lastSeenAt = users.reduce<Date | null>((latest, user) => (user.lastSeenAt && (!latest || user.lastSeenAt > latest) ? user.lastSeenAt : latest), null);
  const sum = (key: "attended" | "noShow") => report.attendanceOutcome.reduce((total, point) => total + point[key], 0);
  const whatsappConnected = whatsapps.some((item) => item.status === "connected");

  return {
    range,
    account: {
      since: tenant.createdAt,
      planName: planOf(tenant.planKey).name,
      priceCents: priceOn(tenant, todayInBrazil(now)).priceCents,
      nextPrice: nextPrice(tenant, todayInBrazil(now)),
      status: tenant.status,
      trialEndsAt: quota.isTrial ? tenant.trialEndsAt : null,
      messagesUsed: quota.used,
      messagesLimit: quota.limit,
      whatsappConnected,
      logins: people.length,
      lastSeenAt,
    },
    results: { kpis: report.kpis, autonomyRate: report.autonomyRate, attended: sum("attended"), noShow: sum("noShow") },
    attention: [...problems.map((problem) => `Problema em aberto: ${problem.title}`), ...attentionPoints({
      now, logins: people.length, lastSeenAt, whatsappConnected, openQuestions,
      trialEndsAt: quota.isTrial ? tenant.trialEndsAt : null,
      leads: report.kpis.leads, previousLeads: report.kpis.prev?.leads ?? null,
    })],
    events,
    usage: summarize(events),
    people: byPerson(events, people),
    truncated: [hits, audits, messages, moves].some((rows) => rows.length === LIMIT),
    trackedSince: hits.length ? hits.reduce((first, hit) => (hit.hour < first ? hit.hour : first), hits[0]!.hour) : null,
  };
}
export type FechaiUsage = Awaited<ReturnType<typeof loadFechaiUsage>>;
