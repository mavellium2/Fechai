import { prisma } from "@/lib/prisma";
import { appointmentWhereForUnits, leadWhereForUnits, type UnitScopeIds } from "@/modules/units/units";
import { effectiveAddress } from "./address";
import { attendedPeople, buildContactHistory } from "./history";
import { contactOverview } from "./overview";
import { patientCards } from "./patients";
import { contactValue } from "./value";
import { decryptSecret } from "@/lib/crypto";
import { cpfDigits, maskCpf } from "@/lib/cpf";
import { contactSituation } from "./situation";
import { broadcastPhoneVariants } from "@/modules/broadcasts/phone";
import { saidAddress } from "./said-address";

/** Leituras mais recentes de cada fonte do histórico; a tela avisa quando alguma bate no teto. */
export const HISTORY_LIMIT = 100;

const SERVICE_EVENTS = ["crm.opt_out_changed", "handoff.requested", "handoff.assumed", "handoff.transferred", "handoff.returned_to_ai", "handoff.sla_alerted", "crm.contact_edited"];
const CRM_EVENTS = ["crm.tag_changed", "crm.task_changed"];
const FUNNEL_EVENTS = ["crm.stage_changed", "crm.lost_reason_set"];
/** Mensagens lidas para a linha do tempo, que as resume por dia. */
export const MESSAGE_LIMIT = 300;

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
      originChannel: true, disqualifiedAt: true, disqualifiedReason: true, optOutAt: true,
      types: true, patientAt: true, lastVisitAt: true, importedAt: true,
      ownerUserId: true, ownerUser: { select: { name: true, email: true, tenantId: true } },
      lastName: true, sex: true, birthDate: true, zipCode: true, street: true, addressNumber: true, complement: true, neighborhood: true, city: true, state: true, addressEditedAt: true,
      adOrigin: { select: { tenantId: true, code: true, name: true } },
      stage: { select: { name: true } },
      leadTags: { where: { tenantId }, select: { tag: { select: { name: true } } } },
      conversation: { select: {
        id: true, summary: true, summaryAt: true, variables: true, editedVariables: true, followUpReason: true,
        insight: { select: { tenantId: true, city: true } },
        agent: { select: { tenantId: true, name: true, variableDefinitions: true } },
        messages: { where: { role: { in: ["user", "assistant"] } }, orderBy: { createdAt: "asc" }, take: 1, select: { createdAt: true } },
        _count: { select: { messages: true } },
      } },
    },
  });
  if (!lead) return null;

  const tenant = showCrm ? await prisma.tenant.findUnique({ where: { id: tenantId }, select: { funnelBoardEnabledAt: true } }) : null;
  const funnelsSince = tenant?.funnelBoardEnabledAt ?? null;
  // Com os funis, as etapas do CRM anterior valem só até a troca; depois, a trilha.
  const events = showCrm ? [...SERVICE_EVENTS, ...CRM_EVENTS] : SERVICE_EVENTS;
  const trailWhere = funnelsSince
    ? { OR: [{ event: { in: events } }, { event: { in: FUNNEL_EVENTS }, createdAt: { gte: funnelsSince } }] }
    : { event: { in: events } };

  const [lastMessage, notes, appointments, transitions, trail, users, messages, broadcasts, opportunities, tasks, links] = await Promise.all([
    lead.conversation ? prisma.message.findFirst({
      where: { conversationId: lead.conversation.id, conversation: { tenantId }, role: { in: ["user", "assistant"] } },
      orderBy: { createdAt: "desc" }, select: { createdAt: true },
    }) : null,
    prisma.leadNote.findMany({ where: { tenantId, leadId }, orderBy: { createdAt: "desc" }, take: HISTORY_LIMIT,
      select: { id: true, text: true, authorLabel: true, createdAt: true, patientName: true } }),
    prisma.appointment.findMany({
      where: { tenantId, leadId, ...(scope && { AND: appointmentWhereForUnits(scope) }) },
      orderBy: { startsAt: "desc" }, take: HISTORY_LIMIT,
      select: { id: true, title: true, patientName: true, procedure: true, kind: true, startsAt: true, createdAt: true, updatedAt: true,
        status: true, rescheduledAt: true, confirmedAt: true, attendance: true, attendanceAt: true, source: true },
    }),
    showCrm ? prisma.leadTransition.findMany({
      where: { tenantId, leadId, dimension: "stage", ...(funnelsSince && { createdAt: { lt: funnelsSince } }) }, orderBy: { createdAt: "desc" }, take: HISTORY_LIMIT,
      select: { id: true, createdAt: true, lossReasonLabel: true, fromStage: { select: { name: true } }, toStage: { select: { name: true } } },
    }) : [],
    prisma.auditLog.findMany({
      where: { tenantId, targetType: "Lead", targetId: leadId, ...trailWhere },
      orderBy: { createdAt: "desc" }, take: HISTORY_LIMIT,
      select: { id: true, event: true, actorId: true, actorRole: true, meta: true, createdAt: true },
    }),
    prisma.user.findMany({ where: { tenantId }, select: { id: true, name: true, email: true } }),
    lead.conversation ? prisma.message.findMany({
      where: { conversationId: lead.conversation.id, conversation: { tenantId }, role: { in: ["user", "assistant"] } },
      orderBy: { createdAt: "desc" }, take: MESSAGE_LIMIT, select: { id: true, role: true, content: true, createdAt: true },
    }) : [],
    prisma.broadcastRecipient.findMany({
      where: { campaign: { tenantId }, phone: { in: broadcastPhoneVariants(lead.phone) }, status: "sent", isTest: false },
      orderBy: { sentAt: "desc" }, take: HISTORY_LIMIT, select: { id: true, sentAt: true, campaign: { select: { name: true } } },
    }),
    funnelsSince ? prisma.opportunity.findMany({
      where: { tenantId, leadId }, orderBy: [{ openedAt: "desc" }, { id: "desc" }], take: HISTORY_LIMIT,
      select: { id: true, stageId: true, title: true, interest: true, valueCents: true, lossReason: true, lossNote: true, openedAt: true, closedAt: true, stageChangedAt: true, source: true,
        ownerUserId: true, owner: { select: { name: true, email: true } },
        stage: { select: { name: true, outcome: true, systemKey: true, pipeline: { select: { key: true, name: true } } } } },
    }) : [],
    showCrm ? prisma.leadTask.findMany({
      where: { tenantId, leadId, completedAt: null }, orderBy: [{ dueAt: "asc" }, { id: "asc" }], take: HISTORY_LIMIT,
      select: { id: true, text: true, dueAt: true, assignedUserId: true, channel: true, opportunity: { select: { title: true } } },
    }) : [],
    listLinks(tenantId, leadId, scope),
  ]);

  const records = await prisma.clinicorpRecord.findMany({ where: { tenantId, leadId }, orderBy: { happenedAt: "desc" } });
  const patients = await prisma.patient.findMany({
    where: { tenantId, leadId },
    select: { id: true, externalProvider: true, externalId: true, name: true, relation: true, birthDate: true, sex: true, email: true, howDidMeet: true, referredBy: true, cpf: true },
  });
  const names = new Map(users.map((user) => [user.id, user.name?.trim() || user.email]));
  const said = saidAddress(tenantId, lead.conversation);
  // Quem marcou o retorno vem da trilha: a tarefa não guarda o autor.
  const creatorOf = (taskId: string) => {
    const row = trail.find((item) => {
      const meta = item.meta as { action?: string; taskId?: string } | null;
      return item.event === "crm.task_changed" && meta?.action === "create" && meta.taskId === taskId;
    });
    return row?.actorId ? names.get(row.actorId) ?? null : null;
  };
  return {
    lead: {
      ...lead,
      ...effectiveAddress(lead, said),
      adOrigin: lead.adOrigin?.tenantId === tenantId ? lead.adOrigin : null,
      ownerName: lead.ownerUser?.tenantId === tenantId ? lead.ownerUser.name?.trim() || lead.ownerUser.email : null,
      stage: showCrm ? lead.stage : null,
      tags: showCrm ? lead.leadTags.map(({ tag }) => tag.name) : [],
    },
    /// O endereço como o contato falou, enquanto a equipe não assumir o campo.
    saidAddress: lead.addressEditedAt ? null : said.endereco,
    variableDefinitions: lead.conversation?.agent?.tenantId === tenantId ? lead.conversation.agent.variableDefinitions : null,
    firstMessageAt: lead.conversation?.messages[0]?.createdAt ?? null,
    lastMessageAt: lastMessage?.createdAt ?? null,
    people: attendedPeople(appointments),
    patients: patientCards(maskedPatients(patients), records, appointments),
    value: contactValue(records.filter(({ kind }) => kind === "orcamento"), opportunities.map((item) => ({ ...item, outcome: item.stage.outcome }))),
    overview: contactOverview({ records, appointments, lastVisitAt: lead.lastVisitAt, patient: Boolean(lead.patientAt), now: new Date() }),
    history: buildContactHistory({
      records: records.slice(0, HISTORY_LIMIT),
      lead, firstMessageAt: lead.conversation?.messages[0]?.createdAt ?? null, notes, appointments, transitions, trail, names, messages, broadcasts, opportunities }),
    truncated: [notes, appointments, transitions, trail, broadcasts, opportunities].some((rows) => rows.length === HISTORY_LIMIT) || records.length > HISTORY_LIMIT || messages.length === MESSAGE_LIMIT,
    /// Funis de oportunidades visíveis: CRM com funis ligado e `crm:ver`.
    funnels: Boolean(funnelsSince),
    opportunities,
    tasks: tasks.map((task) => ({ ...task, assignee: task.assignedUserId ? names.get(task.assignedUserId) ?? null : null, createdBy: creatorOf(task.id) })),
    links,
    situation: funnelsSince || lead.patientAt ? contactSituation(
      opportunities.map(({ stage }) => ({ funnel: stage.pipeline.key, outcome: stage.outcome })),
      latest([lead.importedAt ? null : lead.createdAt, lead.lastVisitAt, lastMessage?.createdAt, ...appointments.map(({ startsAt }) => startsAt).filter((at) => at <= new Date()), ...opportunities.map(({ stageChangedAt }) => stageChangedAt)]),
      new Date(),
      Boolean(lead.patientAt),
    ) : null,
  };
}
const latest = (dates: (Date | null | undefined)[]) => new Date(Math.max(...dates.map((date) => date?.getTime() ?? 0)));

/** Ligações nos dois sentidos; pessoa fora das unidades de quem olha não aparece. */
async function listLinks(tenantId: string, leadId: string, scope: UnitScopeIds | null | undefined) {
  const person = { select: { id: true, name: true, phone: true } };
  const rows = await prisma.contactLink.findMany({
    where: { tenantId, OR: [{ fromLeadId: leadId }, { toLeadId: leadId }] }, orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, kind: true, fromLeadId: true, fromLead: person, toLead: person },
  });
  const linked = rows.map((row) => {
    const outgoing = row.fromLeadId === leadId;
    return { id: row.id, kind: row.kind, outgoing, other: outgoing ? row.toLead : row.fromLead };
  });
  if (!scope || !linked.length) return linked;
  const visible = new Set((await prisma.lead.findMany({
    where: { tenantId, id: { in: linked.map(({ other }) => other.id) }, ...leadWhereForUnits(scope) }, select: { id: true },
  })).map(({ id }) => id));
  return linked.filter(({ other }) => visible.has(other.id));
}

export type ContactProfile = NonNullable<Awaited<ReturnType<typeof loadContactProfile>>>;

/** O CPF sai daqui só mascarado; o número inteiro serve para apontar cadastro repetido. */
function maskedPatients<T extends { name: string; cpf?: string | null }>(patients: T[]) {
  const digits = patients.map(({ cpf }) => (cpf ? cpfDigits(decryptSecret(cpf)) : null));
  return patients.map(({ cpf, ...patient }, index) => ({
    ...patient,
    cpfMasked: cpf && digits[index] ? maskCpf(digits[index]) : null,
    sameCpfAs: patients.find((__, other) => other !== index && !!digits[index] && digits[other] === digits[index])?.name ?? null,
  }));
}
