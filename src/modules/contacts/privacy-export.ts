import { prisma } from "@/lib/prisma";
import type { Member } from "@/lib/session";
import { attendanceOf, parseKind, situationOf } from "@/modules/scheduling/dimensions";
import { appointmentWhereForUnits, memberUnitScope } from "@/modules/units/units";
import { privacyPatientNameKey } from "./privacy-appointment";
import { contactPrivacyWhere } from "./privacy-scope";

const PAGE_SIZE = 250;

type ContactPrivacyExport = { chunks: () => AsyncGenerator<string, void, void> };
type ExportRow = { id: string };

const page = (after?: string) => ({
  take: PAGE_SIZE,
  orderBy: { id: "asc" as const },
  ...(after ? { where: { id: { gt: after } } } : {}),
});

async function* exportRows<T extends ExportRow>(
  read: (after?: string) => Promise<T[]>,
  serialize: (row: T) => object | null,
) {
  let after: string | undefined;
  let count = 0;
  let pending = 0;
  for (;;) {
    const rows = await read(after);
    for (const row of rows) {
      const data = serialize(row);
      if (data) yield (count++ ? ",\n" : "\n") + JSON.stringify(data);
      else pending++;
    }
    if (rows.length < PAGE_SIZE) break;
    after = rows.at(-1)?.id;
  }
  return { count, pending };
}

export async function prepareContactPrivacyExport(
  tenantId: string, member: Member, leadId: string,
): Promise<ContactPrivacyExport | null> {
  // A operação é autorizada na rota. Reutilize a trava por unidade da ficha.
  if (!tenantId || !member || member.tenantId !== tenantId) return null;
  const units = await memberUnitScope(tenantId, member);
  const { contact: contactWhere, conversation: conversationWhere } = contactPrivacyWhere(tenantId, leadId, units);
  const lead = await prisma.lead.findFirst({
    where: contactWhere,
    select: {
      id: true, name: true, phone: true, whatsappName: true, lastName: true, sex: true, birthDate: true,
      zipCode: true, street: true, addressNumber: true, complement: true, neighborhood: true, city: true, state: true,
      originChannel: true, optOutAt: true, createdAt: true, updatedAt: true,
    },
  });
  if (!lead) return null;

  const conversation = await prisma.conversation.findFirst({
    where: conversationWhere,
    select: { updatedAt: true, closedAt: true, lastInboundAt: true, followUpReason: true },
  });

  const registeredName = privacyPatientNameKey(lead.name);
  const contact = { ...lead, optedOut: Boolean(lead.optOutAt) || conversation?.followUpReason === "stop" };
  async function* chunks() {
    yield "{\n\"metadata\":" + JSON.stringify({
      format: "fechai-contact-privacy-export",
      version: 1,
      exportedAt: new Date().toISOString(),
      requiresReview: true,
      notes: [
        "O arquivo é uma cópia de revisão da clínica. Confira o texto das mensagens e respostas antes de entregá-lo.",
        "Inclui dados locais do contato. Áudios e dados em integrações exigem complemento pelo fluxo da clínica.",
        "Consultas do recorte autorizado sem identificação compatível da pessoa atendida ficam para conferência. Vínculos com outras pessoas, notas internas, CPF e credenciais ficam de fora.",
        "Registros podem mudar durante a leitura.",
      ],
    });
    yield ',\n"contact":' + JSON.stringify(contact);
    yield ',\n"conversation":' + JSON.stringify(conversation && {
      updatedAt: conversation.updatedAt,
      closedAt: conversation.closedAt,
      lastInboundAt: conversation.lastInboundAt,
    });

    yield ',\n"messages":[';
    const messages = yield* exportRows((after) => {
      const { where, ...pagination } = page(after);
      return prisma.message.findMany({
        ...pagination,
        where: { ...where, conversation: conversationWhere, role: { in: ["user", "assistant"] } },
        select: { id: true, role: true, content: true, audioUrl: true, audioSeconds: true, createdAt: true },
      });
    }, ({ role, content, createdAt, audioUrl, audioSeconds }) => ({
      role, content, createdAt, audioSeconds, hasAudio: Boolean(audioUrl) || audioSeconds !== null,
    }));

    yield '\n],\n"appointments":[';
    const appointments = yield* exportRows((after) => {
      const { where, ...pagination } = page(after);
      return prisma.appointment.findMany({
        ...pagination,
        where: {
          ...where, tenantId, leadId, lead: contactWhere,
          ...(units && appointmentWhereForUnits(units)),
          AND: [{ OR: [{ conversationId: null }, { conversation: conversationWhere }] }],
        },
        select: {
          id: true, patientName: true, startsAt: true, endsAt: true, status: true, kind: true,
          attendance: true, confirmedAt: true, rescheduledAt: true, createdAt: true,
        },
      });
    }, (row) => registeredName && privacyPatientNameKey(row.patientName) === registeredName ? {
      startsAt: row.startsAt, endsAt: row.endsAt, status: situationOf(row), kind: parseKind(row.kind),
      attendance: attendanceOf(row), confirmedAt: row.confirmedAt, rescheduledAt: row.rescheduledAt, createdAt: row.createdAt,
    } : null);

    yield '\n],\n"satisfactionResponses":[';
    const satisfaction = yield* exportRows((after) => {
      const { where, ...pagination } = page(after);
      return prisma.satisfactionSurvey.findMany({
        ...pagination,
        where: {
          ...where, tenantId, isTest: false, conversation: conversationWhere,
          OR: [{ ratedAt: { not: null } }, { commentAt: { not: null } }],
        },
        select: { id: true, rating: true, ratedAt: true, comment: true, commentAt: true, commentAudioUrl: true },
      });
    }, ({ rating, ratedAt, comment, commentAt, commentAudioUrl }) => ({
      rating, ratedAt, comment, commentAt, hasAudio: Boolean(commentAudioUrl),
    }));

    yield '\n],\n"opportunities":[';
    const opportunities = yield* exportRows((after) => {
      const { where, ...pagination } = page(after);
      return prisma.opportunity.findMany({
        ...pagination,
        where: { ...where, tenantId, leadId, lead: contactWhere },
        select: {
          id: true, valueCents: true, openedAt: true, closedAt: true,
          stage: { select: { outcome: true, pipeline: { select: { kind: true } } } },
        },
      });
    }, ({ stage, valueCents, openedAt, closedAt }) => ({
      funnel: stage.pipeline.kind, status: stage.outcome, valueCents, openedAt, closedAt,
    }));

    yield '\n],\n"patients":[';
    const patients = yield* exportRows((after) => {
      const { where, ...pagination } = page(after);
      return prisma.patient.findMany({
        ...pagination,
        where: { ...where, tenantId, leadId, lead: contactWhere },
        select: { id: true, name: true, birthDate: true, sex: true, email: true, howDidMeet: true, createdAt: true },
      });
    }, ({ name, birthDate, sex, email, howDidMeet, createdAt }) =>
      registeredName && privacyPatientNameKey(name) === registeredName ? { name, birthDate, sex, email, howDidMeet, createdAt } : null);

    yield '\n],\n"clinicalHistory":[';
    const history = yield* exportRows((after) => {
      const { where, ...pagination } = page(after);
      return prisma.clinicorpRecord.findMany({
        ...pagination,
        where: { ...where, tenantId, leadId, lead: contactWhere },
        select: { id: true, patientName: true, kind: true, title: true, professional: true, happenedAt: true, status: true, valueCents: true },
      });
    }, ({ patientName, kind, title, professional, happenedAt, status, valueCents }) =>
      registeredName && privacyPatientNameKey(patientName) === registeredName
        ? { kind, title, professional, happenedAt, status, valueCents } : null);

    yield '\n],\n"counts":' + JSON.stringify({
      messages: messages.count, appointments: appointments.count,
      satisfactionResponses: satisfaction.count, opportunities: opportunities.count,
      patients: patients.count, clinicalHistory: history.count,
      importedForReview: patients.pending + history.pending,
      appointmentsForReview: appointments.pending,
    }) + ',\n"completed":true\n}';
  }
  return { chunks };
}
