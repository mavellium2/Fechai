import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logProtectedFailure } from "@/lib/protected-log";
import type { Member } from "@/lib/session";
import { withConversationContactLock } from "@/modules/crm/conversation-lock";
import { tryRecordAudit } from "@/modules/audit/log";
import { reference as bitrixReference } from "@/modules/bitrix/mirror";
import { eventUrl } from "@/modules/scheduling/icloud";
import { reminderSource } from "@/modules/scheduling/reminder-dispatch";
import { resolveVoiceObject, voiceObjectKey } from "@/modules/voice/storage";
import { sharedVoiceObjectKeys } from "@/modules/voice/shared-objects";
import { contactPhoneAliases, normalizeBrazilianPhone } from "@/modules/whatsapp/contact-phone";
import { assertSuppressionConfigured, preserveContactSuppression } from "@/modules/whatsapp/contact-suppression";
import { privacyPatientNameKey } from "./privacy-appointment";
import {
  erasureApproval, processErasureDelivery, queueErasureDelivery, type ErasureDestination,
} from "./privacy-erasure-delivery";
import { redactContactReports } from "./privacy-erasure-reports";
import { erasureReviewer } from "./privacy-erasure-request";

type Input = {
  protocol: string; revision: number; reference: string; confirmed: boolean; suppress: boolean;
};
type Result = { ok: true } | { ok: false; error: string };
const unavailable = { ok: false, error: "Confira a aprovação vigente e o protocolo desta ficha." } as const;
const ambiguous = { ok: false, error: "Revise telefones compartilhados, vínculos e dados de terceiros antes de eliminar." } as const;
const active = { ok: false, error: "Confira atendimentos futuros e aguarde os envios e sincronizações em andamento." } as const;
const changed = { ok: false, error: "A ficha mudou após a aprovação. Atualize a prévia e registre uma nova decisão." } as const;
type Db = Prisma.TransactionClient;

function aliasesFor(phone: string) {
  if (!/^\+?\d{8,15}$/.test(phone)) return [phone];
  const normalized = normalizeBrazilianPhone(phone);
  if (!normalized) return [phone];
  return [...new Set([phone, ...contactPhoneAliases(normalized).flatMap((item) => [item, item.slice(2)])])];
}

async function collectAudio(tx: Db, tenantId: string, conversationId: string, tasks: ErasureDestination[]) {
  const messages = await tx.message.findMany({
    where: { conversationId, conversation: { tenantId }, audioUrl: { not: null } }, select: { audioUrl: true },
  });
  const surveys = await tx.satisfactionSurvey.findMany({
    where: { tenantId, conversationId, commentAudioUrl: { not: null } }, select: { commentAudioUrl: true },
  });
  const groups = new Map<string, Set<string>>();
  for (const reference of [...messages.map((m) => m.audioUrl), ...surveys.map((s) => s.commentAudioUrl)]) {
    if (!reference || reference.startsWith("migrating:")) return false;
    const input = { tenantId, conversationId, reference };
    const key = voiceObjectKey(input);
    if (!key) return false;
    if (!reference.startsWith("private:") && reference !== `https://${process.env.BUNNY_PULL_ZONE}/${resolveVoiceObject(input)?.path}`) return false;
    const refs = groups.get(key) ?? new Set<string>();
    refs.add(reference);
    groups.set(key, refs);
  }
  if (!groups.size) return true;
  const shared = await sharedVoiceObjectKeys(tx, tenantId, conversationId);
  for (const [key, refs] of groups) {
    if (shared.has(key)) return false;
    // A remoção legada cobre também as duas cópias privadas. Sem a URL
    // legada cada caminho privado requer sua própria confirmação na origem.
    const legacy = [...refs].find((ref) => !ref.startsWith("private:"));
    for (const reference of legacy ? [legacy] : refs) tasks.push({ service: "Bunny", conversationId, reference });
  }
  return true;
}

async function collectBitrix(
  tx: Db, tenantId: string, leadId: string, ids: string[], tasks: ErasureDestination[], manual: Set<string>,
) {
  const where = { tenantId, OR: [{ kind: "lead", entityId: leadId }, { kind: "appointment", entityId: { in: ids } }] };
  const jobs = await tx.bitrixSyncJob.findMany({
    where, orderBy: { kind: "asc" }, select: {
      id: true, kind: true, entityId: true, connectionKey: true, lockToken: true, uncertain: true, state: true,
      activityId: true, crmId: true, crmEntityType: true, contactId: true, contactManaged: true,
    },
  });
  if (jobs.some((job) => job.lockToken || job.state === "processing")) return null;
  const jobIds = jobs.map((job) => job.id);
  for (const job of jobs) {
    const { connectionKey, entityId, contactId, crmId, crmEntityType, activityId } = job;
    if (job.uncertain) manual.add("Bitrix24");
    if (activityId && job.kind === "appointment") {
      tasks.push({ service: "Bitrix24", connectionKey, kind: "activity", entityTypeId: 0, id: activityId,
        originId: bitrixReference(tenantId, connectionKey, "appointment", entityId) });
    }
    if (job.kind !== "lead") continue;
    if (crmId && (crmEntityType === 1 || crmEntityType === 2)) {
      tasks.push({ service: "Bitrix24", connectionKey, kind: "item", entityTypeId: crmEntityType, id: crmId,
        originId: bitrixReference(tenantId, connectionKey, "crm", entityId) });
    } else if (crmId) manual.add("Bitrix24");
    if (!contactId) continue;
    const shared = await tx.bitrixSyncJob.findFirst({
      where: { tenantId, connectionKey, contactId, id: { notIn: jobIds } }, select: { id: true },
    });
    if (shared || !job.contactManaged) manual.add("Bitrix24");
    else tasks.push({ service: "Bitrix24", connectionKey, kind: "item", entityTypeId: 3, id: contactId,
      originId: bitrixReference(tenantId, connectionKey, "contact", entityId) });
  }
  return jobIds;
}

async function eraseLocal(
  tx: Db, tenantId: string, member: Member, leadId: string, phone: string, input: Input, decision: string,
): Promise<Result> {
  const actor = await erasureReviewer(tx, tenantId, member);
  if (!actor || decision !== erasureApproval(tenantId)) return unavailable;
  const { protocol, revision } = input;
  // Chamadas externas ficam fora desta transação. As travas protegem
  // o protocolo, as FKs e a captura concorrente de payloads pelo Bitrix24.
  await tx.$queryRaw`SELECT id FROM "Lead" WHERE "tenantId" = ${tenantId} AND id = ${leadId} FOR UPDATE`;
  await tx.$queryRaw`SELECT protocol FROM "ContactErasureRequest"
    WHERE "tenantId" = ${tenantId} AND "leadId" = ${leadId} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM "Conversation" WHERE "tenantId" = ${tenantId} AND "leadId" = ${leadId} FOR UPDATE`;
  const foreign = { tenantId: { not: tenantId } };
  const subject = await tx.lead.findFirst({
    where: {
      tenantId, id: leadId, phone, isTest: false, tenant: { status: "active" },
      erasureRequest: { protocol, revision, status: "APPROVED", reviewReference: input.reference, reviewedAt: { not: null } },
    },
    select: {
      name: true, updatedAt: true, optOutAt: true, originChannel: true,
      erasureRequest: { select: { reviewedAt: true, reason: true } },
      adOrigin: { select: { tenantId: true } },
      patients: { select: { name: true, externalProvider: true } },
      clinicorpRecords: { select: { patientName: true } },
      _count: { select: { appointments: { where: foreign }, campaignLinks: { where: foreign } } },
      conversation: { select: {
        id: true, tenantId: true, isTest: true, updatedAt: true, followUpReason: true, whatsappProvider: true,
        insight: { select: { tenantId: true } },
        _count: { select: {
          appointments: { where: foreign }, satisfactionSurveys: { where: foreign },
          knowledgeGapOccurrences: { where: foreign }, reportEvents: { where: foreign },
        } },
      } },
    },
  });
  const review = subject?.erasureRequest;
  if (!subject || !review?.reviewedAt) return unavailable;
  const conversation = subject.conversation;
  if (subject.adOrigin && subject.adOrigin.tenantId !== tenantId || Object.values(subject._count).some(Boolean)
    || conversation && (conversation.tenantId !== tenantId || conversation.isTest || Object.values(conversation._count).some(Boolean)
      || conversation.insight && conversation.insight.tenantId !== tenantId)) return ambiguous;
  if (subject.updatedAt > review.reviewedAt || conversation && conversation.updatedAt > review.reviewedAt) return changed;

  const phones = aliasesFor(phone);
  if (await tx.lead.findFirst({ where: { tenantId, id: { not: leadId }, phone: { in: phones } }, select: { id: true } })) return ambiguous;
  const conversationId = conversation?.id;
  const conversations = conversationId ? [conversationId] : [];
  if (conversationId) {
    await tx.$queryRaw`SELECT id FROM "SatisfactionSurvey" WHERE "tenantId" = ${tenantId}
      AND "conversationId" = ${conversationId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "KnowledgeGapOccurrence" WHERE "tenantId" = ${tenantId}
      AND "conversationId" = ${conversationId} FOR UPDATE`;
  }
  const after = { gt: review.reviewedAt };
  if (await tx.message.findFirst({ where: { conversation: { tenantId }, conversationId: { in: conversations }, createdAt: after }, select: { id: true } })
    || await tx.satisfactionSurvey.findFirst({ where: { tenantId, conversationId: { in: conversations }, updatedAt: after }, select: { id: true } })
    || await tx.leadNote.findFirst({ where: { tenantId, leadId, createdAt: after }, select: { id: true } })
    || await tx.leadTask.findFirst({ where: { tenantId, leadId, createdAt: after }, select: { id: true } })
    || await tx.opportunity.findFirst({ where: { tenantId, leadId, updatedAt: after }, select: { id: true } })) return changed;
  await tx.$queryRaw`SELECT id FROM "Appointment" WHERE "tenantId" = ${tenantId}
    AND ("leadId" = ${leadId} OR "conversationId" = ${conversationId ?? null}) FOR UPDATE`;
  const appointments = await tx.appointment.findMany({
    where: { tenantId, OR: [{ leadId }, { conversationId: { in: conversations } }] },
    select: {
      id: true, leadId: true, conversationId: true, patientName: true, endsAt: true, status: true, updatedAt: true,
      googleEventId: true, icloudEventUrl: true, clinicorpAppointmentId: true,
      clinicorpSync: { select: { tenantId: true, state: true, externalId: true } },
      rescheduleHistory: { select: { tenantId: true, clinicorpAppointmentId: true } },
    },
  });
  const ids = appointments.map((a) => a.id);
  const tasks: ErasureDestination[] = [];
  const manual = new Set<string>();
  if (await tx.auditLog.findFirst({
    where: { tenantId, targetId: { in: [leadId, ...conversations, ...ids] } }, select: { id: true },
  })) manual.add("auditoria histórica");
  if (ids.length) {
    await tx.$queryRaw`SELECT sync.id FROM "ClinicorpAppointmentSync" sync JOIN "Appointment" a ON a.id = sync."appointmentId"
      WHERE sync."tenantId" = ${tenantId} AND a."tenantId" = ${tenantId}
        AND (a."leadId" = ${leadId} OR a."conversationId" = ${conversationId ?? null}) FOR UPDATE OF sync`;
    if (await tx.clinicorpAppointmentSync.findFirst({
      where: { tenantId, appointmentId: { in: ids }, state: "processing" }, select: { id: true },
    })) return active;
  }
  const sources = new Set<string>();
  const clinicorp = new Set<string>();
  const patient = privacyPatientNameKey(subject.name);
  // Um número pode ser de uma família: o histórico de outra pessoa não pode sair junto.
  const imported = [...subject.patients.map((p) => p.name), ...subject.clinicorpRecords.flatMap((r) => r.patientName ?? [])];
  if (imported.some((name) => !patient || privacyPatientNameKey(name) !== patient)) return ambiguous;
  // O cadastro continua no Clinicorp, e a próxima leitura traria a pessoa de volta.
  if (subject.patients.some((p) => p.externalProvider === "clinicorp") || subject.clinicorpRecords.length) manual.add("Clinicorp");
  for (const a of appointments) {
    if (a.leadId && a.leadId !== leadId || a.conversationId && a.conversationId !== conversationId
      || !patient || privacyPatientNameKey(a.patientName) !== patient || a.clinicorpSync && a.clinicorpSync.tenantId !== tenantId
      || a.rescheduleHistory.some((row) => row.tenantId !== tenantId)) return ambiguous;
    if (a.updatedAt > review.reviewedAt) return changed;
    if (a.status !== "canceled" && a.endsAt > new Date() || a.clinicorpSync?.state === "processing") return active;
    sources.add(reminderSource(a.id));
    for (const linked of [a.clinicorpAppointmentId, a.clinicorpSync?.externalId, ...a.rescheduleHistory.map((r) => r.clinicorpAppointmentId)]) {
      if (linked) { sources.add(reminderSource(a.id, linked)); clinicorp.add(linked); }
    }
    if (a.clinicorpSync || clinicorp.size) manual.add("Clinicorp");
    if (a.googleEventId) {
      const google = await tx.calendarIntegration.findUnique({ where: { tenantId }, select: { id: true, calendarId: true, accountEmail: true } });
      if (!google?.accountEmail) manual.add("Google");
      else tasks.push({ service: "Google", eventId: a.googleEventId, ...google, accountEmail: google.accountEmail });
    }
    if (a.icloudEventUrl) {
      const icloud = await tx.icloudCalendarIntegration.findUnique({ where: { tenantId }, select: { id: true, calendarUrl: true } });
      if (!icloud?.calendarUrl || eventUrl(icloud.calendarUrl, a.id) !== a.icloudEventUrl) manual.add("iCloud");
      else tasks.push({ service: "iCloud", url: a.icloudEventUrl, appointmentId: a.id, integrationId: icloud.id });
    }
  }
  if (ids.length && await tx.appointment.findFirst({
    where: { tenantId, id: { notIn: ids }, OR: [
      { clinicorpAppointmentId: { in: [...clinicorp] } },
      { googleEventId: { in: appointments.flatMap((a) => a.googleEventId ? [a.googleEventId] : []) } },
      { icloudEventUrl: { in: appointments.flatMap((a) => a.icloudEventUrl ? [a.icloudEventUrl] : []) } },
    ] }, select: { id: true },
  })) return ambiguous;
  if (conversationId && !await collectAudio(tx, tenantId, conversationId, tasks)) return ambiguous;
  const jobs = await collectBitrix(tx, tenantId, leadId, ids, tasks, manual);
  if (!jobs) return active;

  const recipients = await tx.broadcastRecipient.findMany({
    where: { campaign: { tenantId }, isTest: false, OR: [
      { conversationId: { in: conversations } }, { appointmentId: { in: ids } }, { phone: { in: phones } },
    ] }, select: { id: true, status: true, conversationId: true, appointmentId: true, phone: true, whatsappMessageId: true },
  });
  const reminders = await tx.reminderDispatch.findMany({
    where: { tenantId, OR: [{ conversationId: { in: conversations } }, { sourceKey: { in: [...sources] } }] },
    select: { id: true, state: true, conversationId: true, messageId: true },
  });
  if (recipients.some((r) => !phones.includes(r.phone) || r.conversationId && r.conversationId !== conversationId
    || r.appointmentId && !ids.includes(r.appointmentId)) || reminders.some((r) => r.conversationId && r.conversationId !== conversationId)) return ambiguous;
  if (recipients.some((r) => r.status === "sending") || reminders.some((r) => r.state === "sending")
    || await tx.satisfactionSurvey.findFirst({ where: { tenantId, conversationId: { in: conversations }, status: "sending" }, select: { id: true } })
    || await tx.knowledgeGapOccurrence.findFirst({ where: { tenantId, conversationId: { in: conversations }, resumeStatus: "sending" }, select: { id: true } })) return active;
  if (conversation?.whatsappProvider || subject.originChannel?.startsWith("whatsapp") || recipients.length || reminders.length
    || await tx.satisfactionSurvey.findFirst({ where: { tenantId, conversationId: { in: conversations } }, select: { id: true } })
    || await tx.message.findFirst({ where: { conversation: { tenantId }, conversationId: { in: conversations }, whatsappMessageId: { not: null } }, select: { id: true } })) manual.add("WhatsApp");

  const dialable = /^\+?\d{8,15}$/.test(phone);
  if (!dialable && input.suppress) return ambiguous;
  const suppressed = dialable && await preserveContactSuppression(tx, tenantId, phone,
    input.suppress || Boolean(subject.optOutAt) || conversation?.followUpReason === "stop");
  const pending = await queueErasureDelivery(tx, tenantId, protocol, decision, tasks, manual);
  const reports = await redactContactReports(tx, tenantId, { leadId, conversationId, appointments: ids, phones });
  await tx.$executeRaw`UPDATE "CampaignOverride" SET "leadIds" = array_remove("leadIds", ${leadId})
    WHERE "tenantId" = ${tenantId} AND ${leadId} = ANY("leadIds")`;
  await tx.broadcastReceipt.deleteMany({ where: { tenantId, OR: [
    { recipientPhone: { in: phones } }, { messageId: { in: recipients.flatMap((r) => r.whatsappMessageId ? [r.whatsappMessageId] : []) } },
  ] } });
  await tx.reminderReceipt.deleteMany({ where: { tenantId, messageId: { in: reminders.flatMap((r) => r.messageId ? [r.messageId] : []) } } });
  const broadcast = await tx.broadcastRecipient.deleteMany({ where: { campaign: { tenantId }, id: { in: recipients.map((r) => r.id) }, status: { not: "sending" } } });
  const dispatch = await tx.reminderDispatch.deleteMany({ where: { tenantId, id: { in: reminders.map((r) => r.id) }, state: { not: "sending" } } });
  const mirrors = await tx.bitrixSyncJob.deleteMany({ where: { tenantId, id: { in: jobs }, state: { not: "processing" }, lockToken: null } });
  if (broadcast.count !== recipients.length || dispatch.count !== reminders.length || mirrors.count !== jobs.length) throw new Error("Envio em curso.");
  await tx.clinicorpReminder.deleteMany({ where: { tenantId, clinicorpAppointmentId: { in: [...clinicorp] } } });
  await tx.appointment.deleteMany({ where: { tenantId, id: { in: ids } } });
  const removed = await tx.lead.deleteMany({ where: { tenantId, id: leadId, isTest: false } });
  if (removed.count !== 1 || !await tryRecordAudit({
    event: "privacy.contact_erased", tenantId, actor, target: { type: "ContactErasureRequest", id: protocol },
    meta: { reason: review.reason, revision, appointments: ids.length, reports, suppressed, pending, manual: [...manual] },
  }, tx)) throw new Error("A eliminação exige auditoria.");
  return { ok: true };
}

export async function executeContactErasure(tenantId: string, member: Member, leadId: string, input: Input): Promise<Result> {
  try {
    const decision = erasureApproval(tenantId);
    if (!decision) return { ok: false, error: "A política de eliminação da clínica ainda precisa de aprovação." };
    if (input.confirmed !== true || typeof input.suppress !== "boolean" || !Number.isSafeInteger(input.revision) || input.revision < 1
      || !/^[a-z0-9_-]{1,128}$/i.test(leadId) || !/^[A-Z]{2,16}-[0-9]{1,10}$/.test(input.reference)
      || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(input.protocol)
      || !await erasureReviewer(prisma, tenantId, member)) return unavailable;
    assertSuppressionConfigured();
    const lead = await prisma.lead.findFirst({ where: { tenantId, id: leadId, isTest: false }, select: { phone: true } });
    if (!lead) return unavailable;
    const result = await withConversationContactLock(tenantId, lead.phone, (tx) =>
      eraseLocal(tx, tenantId, member, leadId, lead.phone, input, decision));
    if (result.ok) {
      await processErasureDelivery(tenantId, member, input.protocol).catch(() => {
        logProtectedFailure("[contatos] remoção externa pendente de conferência");
      });
    }
    return result;
  } catch {
    logProtectedFailure("[contatos] falha ao eliminar dados da ficha");
    return { ok: false, error: "Não foi possível concluir a eliminação local. Confira as configurações e tente novamente." };
  }
}
