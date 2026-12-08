import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { isCalendarDate } from "@/lib/calendar-date";
import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { normalizeBroadcastPhone } from "@/modules/broadcasts/phone";
import { parseScheduleConfig } from "@/modules/scheduling/config";
import { BIRTHDAY_REMINDER_SOURCE_PREFIX, claimReminder, finishReminder, reminderAlreadyHandled } from "@/modules/scheduling/reminder-dispatch";
import { dayKeyInZone, timeInZone } from "@/modules/scheduling/time";
import { setConversationChannel } from "@/modules/whatsapp/instances";
import { unitAgentId } from "@/modules/units/units";
import { parseBirthdayReminderConfig } from "./birthday-config";
import { birthdayPhoneVariants, loadBirthdayContact, prepareBirthdayDelivery, type BirthdayTemplateCache } from "./birthday-delivery";
import { activeCrm } from "./lead-scope";

const BATCH_SIZE = 100;
const activeBirthdayAgent = {
  archived: false, enabled: true, birthdayReminderConfig: { path: ["enabled"], equals: true },
};
const agentOrder = [{ isPrimary: "desc" }, { createdAt: "asc" }, { id: "asc" }] satisfies Prisma.AgentOrderByWithRelationInput[];
const leadSelect = { id: true, phone: true, name: true, birthDate: true } as const;
type BirthdayLead = Prisma.LeadGetPayload<{ select: typeof leadSelect }>;
type BirthdayContact = NonNullable<Awaited<ReturnType<typeof loadBirthdayContact>>>;
type BirthdayDelivery = NonNullable<Awaited<ReturnType<typeof prepareBirthdayDelivery>>>;
type ScanWindow = { localDay: string; timezone: string; clock: () => Date };

/** Converte o dia civil do envio no aniversário a que ele se refere. */
function birthdayOccurrence(localDay: string, dayOffset: number): Date {
  const birthday = new Date(`${localDay}T00:00:00Z`);
  birthday.setUTCDate(birthday.getUTCDate() - dayOffset);
  return birthday;
}

const monthAndDay = (date: Date) => date.toISOString().slice(5, 10);

export async function scanBirthdayReminders(now?: Date) {
  const clock = () => now ?? new Date();
  const tenants = await systemScope("varredura de aniversariantes do CRM", () => prisma.tenant.findMany({
    where: { ...activeCrm, agents: { some: activeBirthdayAgent } },
    select: { id: true },
  }));
  const result = { tenants: tenants.length, scanned: 0, sent: 0, unknown: 0 };
  const templates: BirthdayTemplateCache = new Map();

  for (const { id: tenantId } of tenants) {
    try {
      const [primary, activeAgents] = await Promise.all([
        prisma.agent.findFirst({
          where: { tenantId, archived: false, tenant: activeCrm },
          orderBy: agentOrder,
          select: { id: true, actions: { where: { tenantId, key: "schedule_meeting" }, select: { config: true } } },
        }),
        prisma.agent.findMany({
          where: { tenantId, ...activeBirthdayAgent, tenant: activeCrm },
          select: { birthdayReminderConfig: true },
        }),
      ]);
      if (!primary) continue;
      const { timezone } = parseScheduleConfig(primary.actions[0]?.config);
      const scanAt = clock();
      const localDay = dayKeyInZone(scanAt, timezone);
      const localTime = timeInZone(scanAt, timezone);
      const dueBirthdays = new Set<string>();
      for (const agent of activeAgents) {
        const config = parseBirthdayReminderConfig(agent.birthdayReminderConfig);
        if (config.enabled && config.sendTime <= localTime) {
          dueBirthdays.add(monthAndDay(birthdayOccurrence(localDay, config.dayOffset)));
        }
      }
      if (!dueBirthdays.size) continue;
      const window = { localDay, timezone, clock };
      const stillToday = () => dayKeyInZone(clock(), timezone) === localDay;
      let cursor = "";
      while (stillToday()) {
        // A ficha salva AAAA-MM-DD. Filtre pelo mês e dia sem converter
        // valores legados em SQL, para que uma data inválida não aborte o lote.
        const leads = await prisma.$queryRaw<BirthdayLead[]>`
          SELECT "id", "phone", "name", "birthDate"
          FROM "Lead"
          WHERE "tenantId" = ${tenantId} AND NOT "isTest" AND "id" > ${cursor}
            AND RIGHT("birthDate", 5) IN (${Prisma.join([...dueBirthdays])})
            AND "birthDate" <= ${localDay}
          ORDER BY "id"
          LIMIT ${BATCH_SIZE}
        `;
        for (const lead of leads) {
          if (!stillToday()) break;
          result.scanned++;
          try {
            const outcome = await remindContact(tenantId, primary.id, lead, templates, window);
            if (outcome) result[outcome]++;
          } catch {
            console.error("[aniversariantes] Falha ao processar um lembrete.");
          }
        }
        if (leads.length < BATCH_SIZE) break;
        cursor = leads[leads.length - 1].id;
      }
    } catch {
      console.error("[aniversariantes] Falha ao ler os aniversariantes de uma conta.");
    }
  }
  return result;
}

async function birthdayAgent(tenantId: string, primaryId: string, contact: BirthdayContact) {
  const instanceId = contact.conversation?.whatsappInstanceId;
  const instance = !contact.conversation?.agentId && instanceId
    ? await prisma.whatsappInstance.findFirst({ where: { tenantId, id: instanceId }, select: { unitId: true } })
    : null;
  const agentId = contact.conversation?.agentId ?? await unitAgentId(tenantId, instance?.unitId) ?? primaryId;
  return prisma.agent.findFirst({
    where: { tenantId, id: agentId, archived: false, enabled: true, tenant: activeCrm },
    select: { id: true, birthdayReminderConfig: true },
  });
}

async function remindContact(
  tenantId: string, primaryId: string, lead: BirthdayLead,
  templates: BirthdayTemplateCache, { localDay, timezone, clock }: ScanWindow,
): Promise<"sent" | "unknown" | undefined> {
  const phone = normalizeBroadcastPhone(lead.phone);
  if (!phone || !lead.birthDate || !isCalendarDate(lead.birthDate)) return;

  const contact = await loadBirthdayContact(tenantId, lead);
  if (!contact) return;
  const agent = await birthdayAgent(tenantId, primaryId, contact);
  const config = parseBirthdayReminderConfig(agent?.birthdayReminderConfig);
  if (!agent || !config.enabled) return;
  const occurrence = birthdayOccurrence(localDay, config.dayOffset);
  const stillDue = () => {
    const at = clock();
    return dayKeyInZone(at, timezone) === localDay && timeInZone(at, timezone) >= config.sendTime;
  };
  if (lead.birthDate.slice(5) !== monthAndDay(occurrence) || !stillDue()) return;

  // As duas grafias do celular brasileiro compartilham uma tentativa por ano.
  const canonicalPhone = birthdayPhoneVariants(phone).sort()[0];
  const contactKey = createHash("sha256").update(tenantId).update(":").update(canonicalPhone).digest("hex");
  // A chave usa o ano da ocorrência do aniversário, inclusive quando o envio cruza a virada.
  const key = {
    tenantId, sourceKey: BIRTHDAY_REMINDER_SOURCE_PREFIX + contactKey,
    startsAt: new Date(Date.UTC(occurrence.getUTCFullYear(), 0, 1)), minutesBefore: 0,
  };
  if (await reminderAlreadyHandled(key)) return;

  const delivery = await prepareBirthdayDelivery(tenantId, contact, config, templates);
  if (!delivery || !stillDue()) return;

  // A consulta ao WhatsApp pode demorar. Releia a elegibilidade local e
  // descarte o preparo se mudaram perfil, conexão, agente ou configuração.
  const currentLead = await prisma.lead.findFirst({ where: {
    tenantId, id: lead.id, isTest: false, birthDate: lead.birthDate, tenant: activeCrm,
  }, select: leadSelect });
  if (!currentLead || currentLead.phone !== lead.phone || currentLead.name !== lead.name) return;
  const currentContact = await loadBirthdayContact(tenantId, currentLead);
  if (!currentContact || JSON.stringify(currentContact) !== JSON.stringify(contact)) return;
  const currentAgent = await birthdayAgent(tenantId, primaryId, currentContact);
  if (currentAgent?.id !== agent.id ||
    JSON.stringify(parseBirthdayReminderConfig(currentAgent?.birthdayReminderConfig)) !== JSON.stringify(config)) return;
  if (!(await connectedForDelivery(tenantId, delivery)) || !stillDue()) return;

  const claim = await claimReminder(key);
  if (!claim) return;
  if (!stillDue()) {
    await finishReminder(claim, "blocked", { reason: "O horário configurado para o envio passou ou mudou." });
    return;
  }

  const messageId = await delivery.send().catch(() => null);
  if (!messageId) {
    await finishReminder(claim, "unknown", { provider: delivery.provider, reason: "O WhatsApp não confirmou o envio." });
    return "unknown";
  }
  await finishReminder(claim, "sent", { provider: delivery.provider, messageId, acceptedAt: clock() });
  try {
    const conversation = delivery.conversationId
      ? await prisma.conversation.findFirst({
          where: { tenantId, id: delivery.conversationId, leadId: delivery.leadId, isTest: false },
          select: { id: true, whatsappProvider: true, whatsappInstanceId: true },
        })
      : await prisma.conversation.upsert({
          where: { tenantId, leadId: delivery.leadId },
          create: { tenantId, leadId: delivery.leadId, agentId: agent.id },
          update: {},
          select: { id: true, whatsappProvider: true, whatsappInstanceId: true },
        });
    if (!conversation) return "sent";
    await setConversationChannel(tenantId, conversation, delivery.provider, { onlyIfUnset: true, instanceId: delivery.instanceId });
    await prisma.message.createMany({ data: { conversationId: conversation.id, role: "assistant", content: delivery.content,
      whatsappMessageId: messageId }, skipDuplicates: true });
    await prisma.reminderDispatch.updateMany({ where: { tenantId, id: claim.id }, data: { conversationId: conversation.id } });
  } catch {
    console.error("[aniversariantes] Envio aceito, mas o histórico não foi registrado por completo.");
  }
  return "sent";
}

async function connectedForDelivery(tenantId: string, delivery: BirthdayDelivery) {
  if (!delivery.instanceId) return false;
  const meta = delivery.provider === "meta";
  return Boolean(await prisma.whatsappInstance.findFirst({
    where: {
      tenantId, id: delivery.instanceId, provider: delivery.provider, status: "connected",
      tenant: { ...activeCrm, ...(meta ? { metaWhatsappEnabled: true } : { evolutionWhatsappEnabled: true }) },
      AND: [
        { OR: [{ unitId: null }, { unit: { tenantId, active: true } }] },
        meta
          ? { OR: [{ metaPhoneNumberId: delivery.externalId }, { metaPhoneNumberId: null, externalId: delivery.externalId }] }
          : { externalId: delivery.externalId, agentReplies: true },
      ],
    },
    select: { id: true },
  }));
}
