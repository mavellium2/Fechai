import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { claimReminder, finishReminder, reminderAlreadyHandled } from "@/modules/scheduling/reminder-dispatch";
import { loadBirthdayContact, prepareBirthdayDelivery, type BirthdayTemplateCache } from "./birthday-delivery";
import { activeCrm } from "./lead-scope";
import { recoveryConfig, recoveryText } from "./no-show-config";

const hour = 3600000;
const enabled = { enabled: true, archived: false, noShowConfig: { path: ["enabled"], equals: true } };

export async function scanNoShows(now = new Date()) {
  const tenants = await systemScope("recuperação de faltas", () => prisma.tenant.findMany({
    where: { ...activeCrm, agents: { some: enabled } }, select: { id: true },
  }));
  const templates: BirthdayTemplateCache = new Map();
  for (const { id: tenantId } of tenants) {
    const rows = await prisma.appointment.findMany({
      where: {
        tenantId, status: "scheduled", attendance: "no_show",
        startsAt: { gte: new Date(+now - 72 * hour), lte: new Date(+now - hour) },
        lead: { tenantId, isTest: false, patientSince: null },
      },
      select: { id: true, startsAt: true, leadId: true },
      orderBy: { startsAt: "desc" },
    });
    const seen = new Set<string>();
    for (const row of rows) {
      if (!row.leadId || seen.has(row.leadId)) continue;
      seen.add(row.leadId);
      try {
        await recover(tenantId, row.id, row.leadId, row.startsAt, now, templates);
      } catch {
        console.error("[faltas] Não foi possível processar uma consulta.");
      }
    }
  }
}

async function recover(tenantId: string, id: string, leadId: string, startsAt: Date, now: Date, templates: BirthdayTemplateCache) {
  const key = { tenantId, sourceKey: "no-show:" + id, startsAt, minutesBefore: 0 };
  if (await reminderAlreadyHandled(key)) return;
  async function eligible() {
    const appointment = await prisma.appointment.findFirst({
      where: {
        tenantId, id, leadId, startsAt, status: "scheduled", attendance: "no_show",
        lead: {
          tenantId, isTest: false, patientSince: null, optOutAt: null,
          appointments: { none: { tenantId, status: { in: ["scheduled", "done"] }, startsAt: { gt: startsAt } } },
          conversation: { tenantId, isTest: false, agentPaused: false, needsHuman: false },
        },
      },
      select: { unitId: true, agentId: true, noShowReason: true, lead: { select: { id: true, phone: true } } },
    });
    if (!appointment?.lead || appointment.noShowReason === "Desistência") return;
    const contact = await loadBirthdayContact(tenantId, appointment.lead);
    const conversation = contact?.conversation;
    if (!contact?.hasWhatsappHistory || contact.leadId !== leadId || !conversation?.whatsappInstanceId) return;
    const instance = await prisma.whatsappInstance.findFirst({
      where: { tenantId, id: conversation.whatsappInstanceId, status: "connected",
        ...(appointment.unitId ? { unitId: appointment.unitId } :
          { OR: [{ unitId: null }, { unit: { tenantId, isPrimary: true, active: true } }] }) },
      select: { id: true },
    });
    if (!instance) return;
    const agentId = conversation.agentId ?? appointment.agentId;
    const agent = await prisma.agent.findFirst({
      where: { tenantId, tenant: activeCrm, ...enabled, ...(agentId ? { id: agentId } : { isPrimary: true }) },
      select: { noShowConfig: true },
    });
    const config = recoveryConfig(agent?.noShowConfig);
    if (!config.enabled || !config.since || startsAt < new Date(config.since)) return;
    const elapsed = +now - +startsAt - config.hours * hour;
    if (elapsed < 0 || elapsed >= 24 * hour) return;
    return { contact, conversationId: conversation.id, instanceId: instance.id, channel: {
      ...config.channel, enabled: true, text: recoveryText(config, !!appointment.noShowReason),
    } };
  }

  const target = await eligible();
  if (!target) return;
  const delivery = await prepareBirthdayDelivery(tenantId, target.contact, target.channel, templates);
  if (!delivery || delivery.instanceId !== target.instanceId || delivery.conversationId !== target.conversationId) return;
  const claim = await claimReminder(key);
  if (!claim) return;
  if (JSON.stringify(target) !== JSON.stringify(await eligible())) {
    await finishReminder(claim, "blocked", { reason: "A consulta ou a conversa mudou." });
    return;
  }
  const messageId = await delivery.send().catch(() => null);
  const { conversationId } = target;
  await finishReminder(claim, messageId ? "sent" : "unknown", {
    provider: delivery.provider, conversationId, messageId, acceptedAt: messageId ? now : undefined,
  });
  if (messageId) await prisma.message.createMany({ data: {
    conversationId, role: "assistant", content: delivery.content, whatsappMessageId: messageId,
  }, skipDuplicates: true });
}
