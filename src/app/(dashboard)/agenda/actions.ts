"use server";

import { revalidatePath } from "next/cache";
import { noShowDetails } from "@/modules/crm/no-show-config";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { requirePermission, type Member } from "@/lib/session";
import { appointmentUnitWhere, resolveUnitScope } from "@/modules/units/units";
import { prisma } from "@/lib/prisma";
import { payloadTooLarge } from "@/lib/rate-limit";
import {
  cancelAppointment,
  createAppointment,
  getScheduleConfig,
  agendaUnitOfContact,
  hasConflictAnywhere,
  setAppointmentAttendance,
  setAppointmentClassification,
  setAppointmentConfirmed,
  type MarkResult,
} from "@/modules/scheduling/repository";
import { ATTENDANCE_LABELS, attendanceOf, parseAttendance, parseKind } from "@/modules/scheduling/dimensions";
import {
  MAX_REMINDER_MINUTES,
  formatReminderLead,
  validateReminders,
  type ReminderRule,
} from "@/modules/scheduling/config";
import { serializeReminderOverride } from "@/modules/scheduling/reminder-override";
import { parseLocalDateTime } from "@/modules/scheduling/time";
import { getClinicorpStatus } from "@/modules/scheduling/clinicorp";
import { getCalendarFeatures } from "@/modules/scheduling/features";
import { AvailabilityUnavailableError } from "@/modules/scheduling/availability-error";

type Result = { ok: boolean; error?: string; info?: string; warning?: string };

function revalidateAgenda() {
  revalidatePath("/agenda");
  revalidatePath("/inicio");
}

/**
 * SEG-07: quem atua só em algumas unidades não mexe em consulta de outra, nem
 * chamando a action por POST direto. Dono, Admin e quem não tem unidade
 * marcada alcançam todas (o filtro vem vazio e não há consulta).
 */
async function outsideUnits(access: { tenantId: string; member: Member }, appointmentId: string): Promise<boolean> {
  const scope = await appointmentUnitWhere(access.tenantId, access.member);
  if (!Object.keys(scope).length) return false;
  const reachable = await prisma.appointment.count({ where: { id: appointmentId, tenantId: access.tenantId, AND: [scope] } });
  return reachable === 0;
}

/** Agente cuja configuração de horário vale para a conta (o principal). */
async function primaryAgentId(tenantId: string) {
  const agent = await prisma.agent.findFirst({
    where: { tenantId, archived: false },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    select: { id: true },
  });
  return agent?.id ?? null;
}

const newSchema = z.object({
  title: z.string().trim().min(1, "Dê um nome ao compromisso").max(120),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida"),
  time: z.string().regex(/^\d{1,2}:\d{2}$/, "Hora inválida"),
  durationMinutes: z.coerce.number().int().min(5).max(480),
  leadId: z.string().trim().optional(),
  notes: z.string().trim().max(500).optional(),
  kind: z.string().optional(),
  procedure: z.string().trim().max(120).optional(),
});

/**
 * Marcar um horário à mão.
 *
 * Fora do expediente é PERMITIDO aqui, ao contrário do que o agente pode fazer:
 * o dono do negócio encaixa um cliente às 20h quando quiser — a regra de
 * horário existe para o agente não prometer o que não deve, não para impedir o
 * humano. O conflito, esse, é bloqueado nos dois casos.
 */
export async function createManualAppointment(
  _prev: Result | null,
  formData: FormData,
): Promise<Result> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };

  const { tenantId, member } = await requirePermission("agenda:operar");
  const parsed = newSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  }
  const { title, date, time, durationMinutes, notes } = parsed.data;

  const agentId = await primaryAgentId(tenantId);
  const cfg = agentId ? await getScheduleConfig(agentId, tenantId) : null;
  const timezone = cfg?.timezone ?? "America/Sao_Paulo";

  const startsAt = parseLocalDateTime(date, time, timezone);
  if (!startsAt) return { ok: false, error: "Data ou hora inválida." };

  const endsAt = new Date(startsAt.getTime() + durationMinutes * 60_000);
  // SEG-07: a unidade escolhida na agenda (só uma das da pessoa) ou, sem ela, a
  // única da pessoa; senão a do número do contato. O conflito é o da agenda dela.
  const scope = await resolveUnitScope(tenantId, member, String(formData.get("unitId") ?? "") || null);
  const unitId = scope.selected ?? (scope.restricted && scope.ids?.length === 1 ? scope.ids[0] : null);
  const unit = await agendaUnitOfContact(tenantId, { unitId, leadId: parsed.data.leadId || null });
  try {
    if (await hasConflictAnywhere(tenantId, startsAt, endsAt, timezone, undefined, undefined, unit)) {
      return { ok: false, error: "Já existe um compromisso nesse horário." };
    }
  } catch (err) {
    if (err instanceof AvailabilityUnavailableError) return { ok: false, error: err.message };
    throw err;
  }

  // Contato opcional — e sempre validado contra a conta, porque o id vem do
  // formulário. Contato de teste não pode ser agendado.
  let leadId: string | null = null;
  const [features, clinicorp] = await Promise.all([getCalendarFeatures(tenantId), getClinicorpStatus(tenantId)]);
  const requiresContact = features.clinicorpEnabled && clinicorp?.syncEnabled;
  if (requiresContact && !parsed.data.leadId) {
    return { ok: false, error: "Selecione um contato para enviar o horário ao Clinicorp." };
  }
  if (parsed.data.leadId) {
    const lead = await prisma.lead.findFirst({
      where: { id: parsed.data.leadId, tenantId, isTest: false },
      select: { id: true, phone: true },
    });
    if (!lead) return { ok: false, error: "Contato não encontrado." };
    if (requiresContact && !lead.phone?.replace(/\D/g, "")) {
      return { ok: false, error: "O contato precisa ter telefone para o agendamento no Clinicorp." };
    }
    leadId = lead.id;
  }

  const recoveredFromId = String(formData.get("recoveredFromId") ?? "");
  if (recoveredFromId) {
    if (startsAt <= new Date()) return { ok: false, error: "Escolha um horário futuro." };
    const missed = leadId && await prisma.appointment.findFirst({
      where: { tenantId, id: recoveredFromId, leadId, attendance: "no_show", status: "scheduled",
        startsAt: { lte: new Date() }, AND: [await appointmentUnitWhere(tenantId, member)] },
      select: { unitId: true },
    });
    if (!missed || (missed.unitId && missed.unitId !== (unit?.unitId ?? unitId)))
      return { ok: false, error: "Falta indisponível para este contato e unidade." };
    if (await prisma.appointment.count({ where: { tenantId, recoveredFromId, status: { not: "canceled" } } }))
      return { ok: false, error: "Já existe um agendamento para esta falta." };
  }
  const appointment = await createAppointment({
    recoveredFromId: recoveredFromId || undefined,
    tenantId,
    agentId,
    unitId: unit?.unitId ?? unitId,
    leadId,
    title,
    notes: notes ?? null,
    startsAt,
    durationMinutes,
    source: "manual",
    kind: parseKind(parsed.data.kind),
    procedure: parsed.data.procedure || null,
    timezone,
  });

  revalidateAgenda();
  revalidatePath("/integracoes");
  if (appointment.clinicorpSync.status === "failed") {
    if (appointment.clinicorpSync.reason === "conflict") {
      return { ok: false, error: "O Clinicorp recusou esse horário porque já está ocupado. Nenhuma nova consulta foi confirmada. Escolha outro horário." };
    }
    if (appointment.clinicorpSync.automatic) return {
      ok: true, info: "Horário reservado. O registro no Clinicorp está sendo concluído automaticamente.",
    };
    return { ok: true, info: "Compromisso salvo no fechai.",
      warning: `O envio ao Clinicorp não foi confirmado. ${appointment.clinicorpSync.error} Não crie outro compromisso: confira a agenda da clínica e a integração.` };
  }
  return { ok: true, info: "Compromisso marcado." };
}

export async function cancelAppointmentAction(id: string): Promise<Result> {
  const access = await requirePermission("agenda:operar");
  const { tenantId } = access;
  if (await outsideUnits(access, id)) return { ok: false, error: "Compromisso não encontrado." };
  const current = await prisma.appointment.findFirst({ where: { id, tenantId }, select: { status: true, attendance: true } });
  if (!current) return { ok: false, error: "Compromisso não encontrado." };
  // O que aconteceu não deixa de ter acontecido: desfaça a marcação antes.
  if (attendanceOf(current) !== "unknown") {
    return { ok: false, error: "Esta consulta já tem comparecimento marcado. Desfaça a marcação antes de cancelar." };
  }
  const agentId = await primaryAgentId(tenantId);
  const cfg = agentId ? await getScheduleConfig(agentId, tenantId) : null;
  const canceled = await cancelAppointment(tenantId, id, undefined, { timezone: cfg?.timezone, source: "human" });
  if (!canceled) return { ok: false, error: "Compromisso não encontrado." };
  revalidateAgenda();
  return { ok: true, info: "Compromisso cancelado e mantido na agenda do Fechai com a observação.",
    ...("clinicorpCancellationAccepted" in canceled && !canceled.clinicorpCancellationAccepted
      ? { warning: "O Clinicorp não confirmou o cancelamento. Confira a agenda da clínica." } : {}),
  };
}

function markError(result: MarkResult, notAllowed: string): Result | null {
  if (result === "not_found") return { ok: false, error: "Compromisso não encontrado." };
  if (result === "not_allowed") return { ok: false, error: notAllowed };
  return null;
}

/**
 * Compareceu / faltou / desfazer. Só depois do horário: antes disso é
 * previsão, e é justamente o que o relatório não pode contar como presença.
 */
export async function setAttendanceAction(id: string, value: string, details?: { reason: string; note: string }): Promise<Result> {
  const access = await requirePermission("agenda:operar");
  const { tenantId } = access;
  if (await outsideUnits(access, id)) return { ok: false, error: "Compromisso não encontrado." };
  const attendance = parseAttendance(value);
  if (!attendance) return { ok: false, error: "Comparecimento inválido." };
  const parsed = noShowDetails.safeParse(details ?? { reason: "", note: "" });
  if (!parsed.success) return { ok: false, error: "Confira o motivo e a observação." };
  const failed = markError(await setAppointmentAttendance(tenantId, id, attendance, new Date(), parsed.data),
    "Comparecimento só pode ser marcado depois do horário da consulta, e não em consulta cancelada.");
  if (failed) return failed;
  revalidateAgenda();
  return { ok: true, info: attendance === "unknown" ? "Comparecimento voltou a não verificado." : `Marcado: ${ATTENDANCE_LABELS[attendance].toLowerCase()}.` };
}

/** Confirmar não é comparecer: só registra que o paciente disse que vem. */
export async function setConfirmedAction(id: string, confirmed: boolean): Promise<Result> {
  const access = await requirePermission("agenda:operar");
  const { tenantId } = access;
  if (await outsideUnits(access, id)) return { ok: false, error: "Compromisso não encontrado." };
  const failed = markError(await setAppointmentConfirmed(tenantId, id, confirmed),
    "Só dá para confirmar uma consulta de pé que ainda não aconteceu.");
  if (failed) return failed;
  revalidateAgenda();
  return { ok: true, info: confirmed ? "Consulta confirmada." : "Confirmação removida." };
}

const classificationSchema = z.object({
  kind: z.string().optional(),
  procedure: z.string().trim().max(120, "Procedimento com no máximo 120 caracteres.").optional(),
});

export async function setClassificationAction(id: string, input: { kind: string; procedure: string }): Promise<Result> {
  const access = await requirePermission("agenda:operar");
  const { tenantId } = access;
  if (await outsideUnits(access, id)) return { ok: false, error: "Compromisso não encontrado." };
  const parsed = classificationSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  // Valor desconhecido não vira um tipo chutado: só vazio volta a "não classificado".
  const kind = parseKind(parsed.data.kind);
  if (parsed.data.kind && !kind) return { ok: false, error: "Tipo inválido." };
  const ok = await setAppointmentClassification(tenantId, id, { kind, procedure: parsed.data.procedure || null });
  if (!ok) return { ok: false, error: "Compromisso não encontrado." };
  revalidateAgenda();
  return { ok: true, info: "Classificação salva." };
}

// --------------------------------------------- lembretes de uma consulta

const reminderRuleSchema = z.object({
  minutesBefore: z.coerce.number().int()
    .min(1, "A antecedência mínima de um lembrete é 1 minuto.")
    .max(MAX_REMINDER_MINUTES, `A antecedência máxima de um lembrete é ${formatReminderLead(MAX_REMINDER_MINUTES)}.`),
  template: z.string().trim().max(500),
  sendTime: z.string().optional(),
});

/**
 * Lembretes só desta consulta, sobrescrevendo os do agente.
 *
 * Existe porque o padrão do agente serve ao caso comum, não a toda consulta:
 * um procedimento que exige preparo pede um aviso que a consulta de rotina
 * não pede. `reminders: null` devolve a consulta ao padrão do agente; uma
 * lista vazia é a escolha "esta não recebe lembrete", que é diferente — ver
 * `modules/scheduling/reminder-override.ts`.
 */
export async function saveAppointmentRemindersAction(
  id: string,
  reminders: ReminderRule[] | null,
): Promise<Result> {
  const access = await requirePermission("agenda:operar");
  const { tenantId } = access;
  if (await outsideUnits(access, id)) return { ok: false, error: "Compromisso não encontrado." };

  if (reminders !== null) {
    const parsed = z.array(reminderRuleSchema).safeParse(reminders);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Lembretes inválidos." };
    }
    const error = validateReminders(parsed.data);
    if (error) return { ok: false, error };
  }

  // `updateMany` com o tenant no WHERE: o id vem do cliente, e sem essa
  // checagem trocar o id na requisição alcançaria a agenda de outra conta.
  const updated = await prisma.appointment.updateMany({
    where: { id, tenantId },
    data: {
      reminderOverride: serializeReminderOverride(reminders) ?? Prisma.DbNull,
      // Os disparos já enviados continuam marcados: mudar a régua não pode
      // fazer o paciente receber de novo um aviso que já recebeu. Os que
      // ainda não saíram passam a seguir a lista nova.
    },
  });
  if (updated.count === 0) return { ok: false, error: "Compromisso não encontrado." };

  revalidateAgenda();
  return {
    ok: true,
    info: reminders === null
      ? "Esta consulta voltou a seguir os lembretes do agente."
      : "Lembretes desta consulta salvos.",
  };
}
