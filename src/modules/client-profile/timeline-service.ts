import { prisma } from "@/lib/prisma";
import { AUDIT_EVENTS } from "@/modules/audit/events";
import { todayInBrazil } from "./profile-view";
import { serviceLabel } from "./suppliers";
import { listClientSuppliers } from "./suppliers-service";
import { outageLabel, sortTimeline, type EventData, type TimelineItem, type TimelineKind } from "./timeline";

/** Meio-dia UTC do dia 1: não muda de mês no fuso daqui. */
const monthDate = (month: string) => new Date(`${month}-01T12:00:00Z`);

/** Histórico do cliente. Quem chama já conferiu `requireSuperadmin`. */

const LIMIT = 200;

/** O que da auditoria vira marco do cliente; o resto fica no Histórico de atividades. */
const ACCOUNT_EVENTS = [
  "admin.plan_changed", "admin.tenant_suspended", "admin.tenant_reactivated", "admin.trial_changed", "admin.price_override_changed", "admin.price_agreement_changed",
  "whatsapp.connected", "whatsapp.disconnected", "integration.saved", "integration.removed",
  "team.member_added", "team.deactivated", "report.monthly_finalized", "report.monthly_delivered",
];

const automatic = (id: string, kind: TimelineKind, at: Date, title: string, extra: Partial<TimelineItem> = {}): TimelineItem => ({
  id, kind, occurredOn: todayInBrazil(at), sortAt: at.getTime(), title,
  details: null, nextSteps: null, resolution: null, open: null, participantKeys: [], author: null, automatic: true, ...extra,
});

export async function loadTimeline(tenantId: string): Promise<TimelineItem[]> {
  const [tenant, events, incidents, campaigns, broadcasts, audits, suppliers] = await Promise.all([
    prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { createdAt: true } }),
    prisma.clientEvent.findMany({ where: { tenantId }, orderBy: [{ occurredOn: "desc" }, { createdAt: "desc" }], take: LIMIT }),
    prisma.whatsappIncident.findMany({ where: { tenantId }, orderBy: { startedAt: "desc" }, take: LIMIT }),
    prisma.campaign.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" }, take: LIMIT, select: { id: true, name: true, objective: true, createdAt: true, activatedAt: true } }),
    prisma.broadcastCampaign.findMany({ where: { tenantId, confirmedAt: { not: null } }, orderBy: { confirmedAt: "desc" }, take: LIMIT, select: { id: true, name: true, confirmedAt: true, confirmedByLabel: true } }),
    prisma.auditLog.findMany({ where: { tenantId, event: { in: ACCOUNT_EVENTS } }, orderBy: { createdAt: "desc" }, take: LIMIT, select: { id: true, event: true, createdAt: true, actorEmail: true, targetLabel: true } }),
    listClientSuppliers(tenantId),
  ]);
  return sortTimeline([
    ...events.map((event): TimelineItem => ({
      id: event.id, kind: event.kind as TimelineKind, occurredOn: event.occurredOn, sortAt: event.createdAt.getTime(), title: event.title,
      details: event.details, nextSteps: event.nextSteps, resolution: event.resolution, open: event.kind === "problema" ? !event.resolved : null,
      participantKeys: event.participantKeys, author: event.createdByLabel, automatic: false,
    })),
    ...incidents.map((incident) => automatic(`queda-${incident.id}`, "problema", incident.startedAt, "WhatsApp caiu", {
      details: `${incident.provider === "meta" ? "API oficial" : "Conexão por QR"}. ${incident.endedAt ? `Ficou fora por ${outageLabel(incident.startedAt, incident.endedAt)}.` : "Ainda fora do ar."}`,
      open: !incident.endedAt,
    })),
    ...campaigns.map((campaign) => automatic(`campanha-${campaign.id}`, "campanha", campaign.activatedAt ?? campaign.createdAt, `Campanha: ${campaign.name}`, { details: campaign.objective })),
    ...broadcasts.map((broadcast) => automatic(`disparo-${broadcast.id}`, "campanha", broadcast.confirmedAt!, `Disparo: ${broadcast.name}`, { author: broadcast.confirmedByLabel })),
    ...audits.map((row) => automatic(`log-${row.id}`, row.event.startsWith("report.") ? "entrega" : "conta", row.createdAt,
      (AUDIT_EVENTS as Record<string, { label: string }>)[row.event]?.label ?? row.event, { details: row.targetLabel, author: row.actorEmail })),
    // Trocas de empresa e de software, no mês informado.
    ...suppliers.flatMap((link) => [
      ...(link.startedOn && link.company ? [automatic(`entrou-${link.id}`, "conta", monthDate(link.startedOn), `${serviceLabel(link.service)}: começaram com ${link.company.name}`)] : []),
      ...(link.endedOn && link.company ? [automatic(`saiu-${link.id}`, "decisao", monthDate(link.endedOn), `${serviceLabel(link.service)}: saíram de ${link.company.name}`, { details: link.endReason })] : []),
    ]),
    automatic("entrada", "conta", tenant.createdAt, "Entrou no Fechai"),
  ]);
}

export async function saveEvent(input: { tenantId: string; data: EventData; actor: { id: string; label: string } }) {
  const { tenantId, actor } = input;
  const { id, ...data } = input.data;
  if (!id) {
    await prisma.clientEvent.create({ data: { ...data, tenantId, createdById: actor.id, createdByLabel: actor.label } });
    return true;
  }
  return (await prisma.clientEvent.updateMany({ where: { id, tenantId }, data })).count === 1;
}

export async function removeEvent(tenantId: string, id: string) {
  const event = await prisma.clientEvent.findFirst({ where: { id, tenantId }, select: { title: true } });
  if (!event) return null;
  await prisma.clientEvent.deleteMany({ where: { id, tenantId } });
  return event.title;
}
