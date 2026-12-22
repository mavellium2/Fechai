import type { Prisma } from "@prisma/client";
import { hasPermission } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import type { Member } from "@/lib/session";
import { reminderSource } from "@/modules/scheduling/reminder-dispatch";
import { appointmentWhereForUnits, leadWhereForUnits } from "@/modules/units/units";
import { privacyPatientNameKey } from "./privacy-appointment";
import { contactPrivacyWhere, readContactPrivacyUnitScope } from "./privacy-scope";

const BATCH_SIZE = 250;

export type ContactPrivacyImpact = {
  counts: {
    conversations: number;
    messages: number;
    voiceReferences: number;
    appointments: number;
    appointmentsWithUnconfirmedName: number;
    appointmentReschedules: number;
    notes: number;
    opportunities: number;
    links: number;
    satisfactionResponses: number;
    satisfactionSurveys: number;
    tasks: number;
    tags: number;
    stageTransitions: number;
    adOrigins: number;
    insights: number;
    conversationAssignments: number;
    handoffNotices: number;
    knowledgeGapOccurrences: number;
    reportEvents: number;
    broadcastRecipients: number;
    reminderDispatches: number;
    campaignLinks: number;
    patients: number;
    clinicorpRecords: number;
  };
  external: { whatsapp: boolean; googleCalendar: boolean; icloud: boolean; clinicorp: boolean; bitrix: boolean };
};

/**
 * Conta os vínculos de uma ficha já autorizada pelo painel. A prévia devolve
 * apenas contagens e sinais locais. Não atribui dados de outros contatos nem
 * confirma que um provedor recebeu ou ainda armazena algo.
 */
export async function loadContactPrivacyImpact(
  tenantId: string, member: Member, leadId: string,
): Promise<ContactPrivacyImpact | null> {
  if (!tenantId || !member || member.tenantId !== tenantId || member.impersonating
    || !hasPermission(member, "conversas:ver") || !hasPermission(member, "pacientes:lgpd")) return null;
  const units = await readContactPrivacyUnitScope(tenantId, member);
  const { contact, conversation } = contactPrivacyWhere(tenantId, leadId, units);
  const subject = await prisma.lead.findFirst({ where: contact, select: { originChannel: true, name: true } });
  if (!subject) return null;

  const record = await prisma.conversation.findFirst({
    where: conversation,
    select: { id: true, whatsappProvider: true, whatsappInstanceId: true, whatsappInboundAt: true },
  });
  const leadRecords = { tenantId, leadId, lead: contact };
  const conversationRecords = { tenantId, conversation };
  const surveyRecords = { ...conversationRecords, isTest: false };
  const relatedLead = { tenantId, isTest: false, ...(units && leadWhereForUnits(units)) };
  const appointmentWhere: Prisma.AppointmentWhereInput = {
    tenantId, ...(units && appointmentWhereForUnits(units)),
    AND: [{ OR: [
      { leadId, lead: contact, OR: [{ conversationId: null }, { conversation }] },
      { leadId: null, conversation },
    ] }],
  };

  const [
    messages, messageVoice, notes, opportunities, links, satisfactionResponses, satisfactionSurveys, surveyVoice,
    tasks, tags, stageTransitions, adOrigins, insights, conversationAssignments, handoffNotices,
    knowledgeGapOccurrences, reportEvents, campaignLinks,
    whatsappMessage, bitrixLead, appointmentReschedules, patients, clinicorpRecords, linked,
  ] = await Promise.all([
    prisma.message.count({ where: { conversation } }),
    prisma.message.count({ where: { conversation, audioUrl: { not: null } } }),
    prisma.leadNote.count({ where: leadRecords }),
    prisma.opportunity.count({ where: leadRecords }),
    prisma.contactLink.count({ where: { tenantId, OR: [
      { fromLeadId: leadId, fromLead: contact, toLead: relatedLead },
      { toLeadId: leadId, toLead: contact, fromLead: relatedLead },
    ] } }),
    prisma.satisfactionSurvey.count({ where: {
      ...surveyRecords, OR: [{ ratedAt: { not: null } }, { commentAt: { not: null } }],
    } }),
    prisma.satisfactionSurvey.count({ where: surveyRecords }),
    prisma.satisfactionSurvey.count({ where: { ...surveyRecords, commentAudioUrl: { not: null } } }),
    prisma.leadTask.count({ where: leadRecords }),
    prisma.leadTag.count({ where: leadRecords }),
    prisma.leadTransition.count({ where: leadRecords }),
    prisma.leadAdOrigin.count({ where: leadRecords }),
    prisma.conversationInsight.count({ where: conversationRecords }),
    prisma.conversationAssignment.count({ where: conversationRecords }),
    prisma.handoffNotice.count({ where: conversationRecords }),
    prisma.knowledgeGapOccurrence.count({ where: { ...conversationRecords, gap: { tenantId } } }),
    prisma.reportEvent.count({ where: conversationRecords }),
    prisma.campaignLead.count({ where: { ...leadRecords, campaign: { tenantId } } }),
    prisma.message.findFirst({ where: { conversation, whatsappMessageId: { not: null } }, select: { id: true } }),
    prisma.bitrixSyncJob.findFirst({ where: { tenantId, kind: "lead", entityId: leadId }, select: { id: true } }),
    prisma.appointmentReschedule.count({ where: { tenantId, appointment: appointmentWhere } }),
    prisma.patient.count({ where: leadRecords }),
    prisma.clinicorpRecord.count({ where: leadRecords }),
    readAppointmentLinks(tenantId, appointmentWhere, privacyPatientNameKey(subject.name), record?.id),
  ]);

  return {
    counts: {
      conversations: Number(Boolean(record)), messages, voiceReferences: messageVoice + surveyVoice,
      appointments: linked.appointments, appointmentsWithUnconfirmedName: linked.appointmentsWithUnconfirmedName,
      appointmentReschedules, notes, opportunities, links, satisfactionResponses, satisfactionSurveys,
      tasks, tags, stageTransitions, adOrigins, insights, conversationAssignments, handoffNotices,
      knowledgeGapOccurrences, reportEvents, campaignLinks, patients, clinicorpRecords,
      broadcastRecipients: linked.broadcastRecipients, reminderDispatches: linked.reminderDispatches,
    },
    external: {
      whatsapp: Boolean(record?.whatsappProvider || record?.whatsappInstanceId || record?.whatsappInboundAt
        || whatsappMessage || linked.broadcastRecipients || linked.reminderDispatches || satisfactionSurveys)
        || subject.originChannel === "whatsapp_meta" || subject.originChannel === "whatsapp_qr",
      googleCalendar: linked.googleCalendar,
      icloud: linked.icloud,
      clinicorp: linked.clinicorp || patients + clinicorpRecords > 0,
      bitrix: Boolean(bitrixLead) || linked.bitrix,
    },
  };
}

async function readAppointmentLinks(tenantId: string, where: Prisma.AppointmentWhereInput, registeredName: string | null, conversationId?: string) {
  const broadcast = { campaign: { tenantId }, isTest: false };
  const [broadcastRecipients, reminderDispatches] = conversationId ? await Promise.all([
    prisma.broadcastRecipient.count({ where: { ...broadcast, conversationId } }),
    prisma.reminderDispatch.count({ where: { tenantId, conversationId } }),
  ]) : [0, 0];
  const totals = {
    appointments: 0, appointmentsWithUnconfirmedName: 0, broadcastRecipients, reminderDispatches,
    googleCalendar: false, icloud: false, clinicorp: false, bitrix: false,
  };
  // Registros que já apontam para uma conversa são contados por esse vínculo.
  // A consulta só complementa a contagem quando não há outra atribuição.
  const unlinked = { conversationId: null };
  const seenSources = new Set<string>();
  let after: string | undefined;
  for (;;) {
    const batch = await prisma.appointment.findMany({
      where: { ...where, ...(after && { id: { gt: after } }) },
      take: BATCH_SIZE, orderBy: { id: "asc" },
      select: {
        id: true, patientName: true, googleEventId: true, icloudEventUrl: true, clinicorpAppointmentId: true,
        clinicorpSync: { select: { tenantId: true } },
        _count: { select: { rescheduleHistory: { where: { tenantId, clinicorpAppointmentId: { not: null } } } } },
      },
    });
    if (!batch.length) break;

    const sourceKeys = [];
    for (const appointment of batch) {
      if (!registeredName || privacyPatientNameKey(appointment.patientName) !== registeredName) {
        totals.appointmentsWithUnconfirmedName++;
      }
      totals.googleCalendar ||= Boolean(appointment.googleEventId);
      totals.icloud ||= Boolean(appointment.icloudEventUrl);
      totals.clinicorp ||= Boolean(appointment.clinicorpAppointmentId || appointment._count.rescheduleHistory)
        || appointment.clinicorpSync?.tenantId === tenantId;
      // O espelho pode ter sido criado depois de um lembrete local já gravado.
      for (const key of [reminderSource(appointment.id), reminderSource(appointment.id, appointment.clinicorpAppointmentId)]) {
        if (seenSources.has(key)) continue;
        seenSources.add(key);
        sourceKeys.push(key);
      }
    }
    const ids = batch.map(({ id }) => id);
    const [broadcasts, reminders, bitrix] = await Promise.all([
      prisma.broadcastRecipient.count({ where: { ...broadcast, ...unlinked, appointmentId: { in: ids } } }),
      prisma.reminderDispatch.count({ where: { tenantId, ...unlinked, sourceKey: { in: sourceKeys } } }),
      totals.bitrix ? null : prisma.bitrixSyncJob.findFirst({
        where: { tenantId, kind: "appointment", entityId: { in: ids } }, select: { id: true },
      }),
    ]);
    totals.appointments += batch.length;
    totals.broadcastRecipients += broadcasts;
    totals.reminderDispatches += reminders;
    totals.bitrix ||= Boolean(bitrix);
    if (batch.length < BATCH_SIZE) break;
    after = batch[batch.length - 1].id;
  }
  return totals;
}
