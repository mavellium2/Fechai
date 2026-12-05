import { prisma } from "@/lib/prisma";
import { appointmentWhereForUnits, leadWhereForUnits, type UnitScopeIds } from "@/modules/units/units";
import { effectiveAddress } from "./address";
import { attendedPeople, buildContactHistory } from "./history";
import { saidAddress } from "./said-address";

/** Leituras mais recentes de cada fonte do histórico; a tela avisa quando alguma bate no teto. */
export const HISTORY_LIMIT = 100;

const SERVICE_EVENTS = ["handoff.requested", "handoff.assumed", "handoff.transferred", "handoff.returned_to_ai", "handoff.sla_alerted", "crm.contact_edited"];
const CRM_EVENTS = ["crm.tag_changed", "crm.task_changed"];

/**
 * O perfil de um contato, dentro da conta e das unidades da pessoa. `showCrm`
 * (CRM ligado e `crm:ver`) libera etapa, etiquetas e o histórico delas.
 * `null` = contato inexistente, de teste ou fora do recorte.
 */
export async function loadContactProfile(input: { tenantId: string; leadId: string; scope: UnitScopeIds | null | undefined; showCrm: boolean }) {
  const { tenantId, leadId, scope, showCrm } = input;
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, tenantId, isTest: false, ...(scope && leadWhereForUnits(scope)) },
    select: {
      id: true, name: true, whatsappName: true, nameEditedAt: true, phone: true, status: true, createdAt: true,
      originChannel: true, disqualifiedAt: true, disqualifiedReason: true,
      lastName: true, sex: true, birthDate: true, zipCode: true, street: true, addressNumber: true, complement: true, neighborhood: true, city: true, state: true, addressEditedAt: true,
      adOrigin: { select: { tenantId: true, code: true, name: true } },
      stage: { select: { name: true } },
      leadTags: { where: { tenantId }, select: { tag: { select: { name: true } } } },
      conversation: { select: {
        id: true, summary: true, variables: true, editedVariables: true,
        insight: { select: { tenantId: true, city: true } },
        agent: { select: { tenantId: true, name: true, variableDefinitions: true } },
        messages: { where: { role: { in: ["user", "assistant"] } }, orderBy: { createdAt: "asc" }, take: 1, select: { createdAt: true } },
        _count: { select: { messages: true } },
      } },
    },
  });
  if (!lead) return null;

  const [lastMessage, notes, appointments, transitions, trail, users] = await Promise.all([
    lead.conversation ? prisma.message.findFirst({
      where: { conversationId: lead.conversation.id, conversation: { tenantId }, role: { in: ["user", "assistant"] } },
      orderBy: { createdAt: "desc" }, select: { createdAt: true },
    }) : null,
    prisma.leadNote.findMany({ where: { tenantId, leadId }, orderBy: { createdAt: "desc" }, take: HISTORY_LIMIT,
      select: { id: true, text: true, authorLabel: true, createdAt: true } }),
    prisma.appointment.findMany({
      where: { tenantId, leadId, ...(scope && { AND: appointmentWhereForUnits(scope) }) },
      orderBy: { startsAt: "desc" }, take: HISTORY_LIMIT,
      select: { id: true, title: true, patientName: true, procedure: true, kind: true, startsAt: true, createdAt: true, updatedAt: true,
        status: true, rescheduledAt: true, confirmedAt: true, attendance: true, attendanceAt: true },
    }),
    showCrm ? prisma.leadTransition.findMany({
      where: { tenantId, leadId, dimension: "stage" }, orderBy: { createdAt: "desc" }, take: HISTORY_LIMIT,
      select: { id: true, createdAt: true, lossReasonLabel: true, fromStage: { select: { name: true } }, toStage: { select: { name: true } } },
    }) : [],
    prisma.auditLog.findMany({
      where: { tenantId, targetType: "Lead", targetId: leadId, event: { in: showCrm ? [...SERVICE_EVENTS, ...CRM_EVENTS] : SERVICE_EVENTS } },
      orderBy: { createdAt: "desc" }, take: HISTORY_LIMIT,
      select: { id: true, event: true, actorId: true, actorRole: true, meta: true, createdAt: true },
    }),
    prisma.user.findMany({ where: { tenantId }, select: { id: true, name: true, email: true } }),
  ]);

  const names = new Map(users.map((user) => [user.id, user.name?.trim() || user.email]));
  const said = saidAddress(tenantId, lead.conversation);
  return {
    lead: {
      ...lead,
      ...effectiveAddress(lead, said),
      adOrigin: lead.adOrigin?.tenantId === tenantId ? lead.adOrigin : null,
      stage: showCrm ? lead.stage : null,
      tags: showCrm ? lead.leadTags.map(({ tag }) => tag.name) : [],
    },
    /// O endereço como o contato falou, enquanto a equipe não assumir o campo.
    saidAddress: lead.addressEditedAt ? null : said.endereco,
    variableDefinitions: lead.conversation?.agent?.tenantId === tenantId ? lead.conversation.agent.variableDefinitions : null,
    firstMessageAt: lead.conversation?.messages[0]?.createdAt ?? null,
    lastMessageAt: lastMessage?.createdAt ?? null,
    people: attendedPeople(appointments),
    history: buildContactHistory({ lead, firstMessageAt: lead.conversation?.messages[0]?.createdAt ?? null, notes, appointments, transitions, trail, names }),
    truncated: [notes, appointments, transitions, trail].some((rows) => rows.length === HISTORY_LIMIT),
  };
}
export type ContactProfile = NonNullable<Awaited<ReturnType<typeof loadContactProfile>>>;
