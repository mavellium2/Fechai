import { blockReminder, claimReminder, finishReminder, markReminderManual, reminderAlreadyHandled, reminderSource, type ReminderClaim } from "../../src/modules/scheduling/reminder-dispatch";
import { recordMessageContext } from "../../src/modules/report-events/message-purpose";
import { prisma } from "../../src/lib/prisma";
import { DEFAULT_REMINDER_MINUTES, isReminderTypeAllowed, renderReminder, type ReminderRule, type ScheduleConfig } from "../../src/modules/scheduling/config";
import { MISSING_IN_CLINICORP_REASON, reminderSkipReason, reminderVerdict } from "../../src/modules/scheduling/clinicorp-reconcile";
import { activePause } from "../../src/modules/campaigns/reminder-pause";
import { parseConversationVariables } from "../../src/modules/crm/variables";
import { isPhoneBlocked } from "../../src/modules/whatsapp/blocklist";
import { dateInZone, timeInZone } from "../../src/lib/time";
import { resolveSpecialReminder, type ClinicorpDays, type SpecialReminder } from "./reminder-clinicorp-rule";
import { loadAccountScheduleConfigs } from "./reminder-config";
import { deliverReminder } from "./reminder-delivery";
import { planReminder } from "./reminder-plan";
import { recheckReminder, type PreparedReminder } from "./reminder-recheck";
import { remindersFor, staleReminders } from "./reminder-rules";
import { loadReminderScan, type ReminderAppointment, type ReminderScan, type ReminderTarget } from "./reminder-scan-data";

export { loadAccountScheduleConfigs } from "./reminder-config";
export { dueReminders, isReminderSendDay, reminderDueAt, remindersFor, staleReminders } from "./reminder-rules";

/**
 * Lembretes pré-consulta. Rodam no mesmo worker do follow-up (mesma varredura
 * periódica), mas é outra regra: o follow-up reage ao silêncio do lead, estes
 * reagem ao relógio da agenda.
 *
 * Uma consulta pode ter vários lembretes ("1 semana antes", "1 dia antes",
 * "2 horas antes"), e cada disparo é marcado sozinho em
 * `Appointment.remindersSent` — um booleano só calaria todos depois do
 * primeiro.
 *
 * Cada passo tem o seu arquivo: `reminder-scan-data` lê, `reminder-plan`
 * decide, `reminder-recheck` confere depois da reserva e `reminder-delivery`
 * envia. Aqui fica só a ordem, que é o que impede mensagem repetida.
 */

type ReminderRun = {
  now: Date;
  target?: ReminderTarget;
  scan: ReminderScan;
  clinicorpDays: ClinicorpDays;
};
type Outcome = "sent" | "outside_window" | "not_sent";

export async function scanAndSendReminders(now: Date = new Date(), target?: ReminderTarget) {
  const configByTenant = await loadAccountScheduleConfigs(target?.tenantId);
  if (configByTenant.size === 0) return { scanned: 0, sent: 0 };

  const scan = await loadReminderScan(configByTenant, now, target);
  await closeOverdue(scan, configByTenant, now);

  const run: ReminderRun = { now, target, scan, clinicorpDays: new Map() };
  const scanned = scan.appointments.length;
  let sent = 0;
  for (const appt of scan.appointments) {
    const cfg = configByTenant.get(appt.tenantId);
    if (!cfg) continue;
    const outcome = await remindAppointment(appt, cfg, run);
    if (outcome === "outside_window") return { scanned, sent, reason: "outside_window" as const };
    if (outcome === "sent") sent++;
  }
  return { scanned, sent };
}

/** Fecha sem enviar os disparos pendentes de consultas que já passaram. */
async function closeOverdue({ overdue, campaignRules }: ReminderScan, configByTenant: Map<string, ScheduleConfig>, now: Date) {
  for (const appt of overdue) {
    const cfg = configByTenant.get(appt.tenantId);
    if (!cfg) continue;
    if (campaignRules === null && appt.leadId) continue;
    const campaign = appt.leadId ? campaignRules?.get(appt.leadId) : undefined;
    const pending = staleReminders(appt, remindersFor(appt, cfg, campaign), now, cfg.timezone);
    if (pending.length === 0) continue;
    await markSent(appt, pending.map((r) => r.minutesBefore), null);
  }
}

/** Os lembretes que valem para a consulta, ou `null` se nada deve sair nesta volta. */
async function rulesForAppointment(appt: ReminderAppointment, cfg: ScheduleConfig, { now, target, scan, clinicorpDays }: ReminderRun) {
  const campaign = !target && appt.leadId ? scan.campaignRules?.get(appt.leadId) : undefined;
  const generalRules = remindersFor(appt, cfg, campaign);
  const resolved = await resolveSpecialReminder(appt, cfg, campaign, now, Boolean(target), clinicorpDays);
  if (!resolved) return null;
  const { special, remote } = resolved;
  // A regra do Clinicorp tem público próprio e ocupa o mesmo disparo da véspera.
  const generalAllowed = isReminderTypeAllowed(cfg, appt.serviceType);
  if (!special && !generalAllowed) return null;
  const rules = special ? [special.reminder, ...(generalAllowed
    ? generalRules.filter((rule) => rule.minutesBefore !== DEFAULT_REMINDER_MINUTES) : [])] : generalRules;
  return rules.length ? { rules, generalRules, special, remote } : null;
}

async function remindAppointment(appt: ReminderAppointment, cfg: ScheduleConfig, run: ReminderRun): Promise<Outcome> {
  const { now, target, scan } = run;
  // Sem conseguir ler as campanhas, não arrisca mandar lembrete que a
  // campanha desligou: espera a próxima volta (o envio explícito passa).
  if (scan.campaignRules === null && appt.leadId && !target) return "not_sent";
  // Pausa da conta: nada sai, nem é marcado — o que vencer nela perde a
  // janela e é fechado sem envio depois, como qualquer disparo atrasado.
  if (scan.pauses === null) return "not_sent";
  const pauses = scan.pauses.get(appt.tenantId) ?? [];
  if (activePause(pauses, now)) return "not_sent";

  const applicable = await rulesForAppointment(appt, cfg, run);
  if (!applicable) return "not_sent";
  const plan = planReminder({ appt, rules: applicable.rules, now, timezone: cfg.timezone, pauses, operation: target?.operation });
  if (plan.kind === "already_sent") return "not_sent";
  if (plan.kind === "nothing_due") {
    if (plan.expired.length) await markSent(appt, plan.expired, null);
    return target?.operation === "send" ? "outside_window" : "not_sent";
  }
  return dispatchReminder({ ...applicable, appt, cfg, now, target, toSend: plan.toSend }, plan.closing, scan);
}

/** Reserva, confere de novo, envia e registra um disparo já decidido. */
async function dispatchReminder(draft: Omit<PreparedReminder, "phone">, closing: number[], scan: ReminderScan): Promise<Outcome> {
  const { appt, cfg, target, toSend, special } = draft;
  const dispatchKey = { tenantId: appt.tenantId, sourceKey: reminderSource(appt.id, appt.clinicorpAppointmentId), startsAt: appt.startsAt, minutesBefore: toSend.minutesBefore };
  // Consulta espelhada no Clinicorp: só lembra o que a leitura de agora
  // confirma. Sem conseguir conferir, espera a próxima volta (a janela do
  // lembrete dura o dia); ausente de lá, o motivo fica visível na agenda.
  if (!target && appt.clinicorpAppointmentId) {
    const verdict = reminderVerdict(scan.reconciled.get(appt.tenantId), appt.id);
    if (verdict === "missing") await blockReminder(dispatchKey, MISSING_IN_CLINICORP_REASON);
    if (verdict !== "send") return "not_sent";
    // Remarcou, desmarcou ou faltou no Clinicorp: não confirma.
    const skip = reminderSkipReason(scan.reconciled.get(appt.tenantId), appt.id);
    if (skip) { await blockReminder(dispatchKey, skip); return "not_sent"; }
  }
  const handled = await reminderAlreadyHandled(dispatchKey);
  if (handled) { await markSent(appt, closing, handled.acceptedAt); return "not_sent"; }
  if (target?.operation === "manual") {
    if (await markReminderManual(dispatchKey, target.userId)) await markSent(appt, closing, null);
    return "not_sent";
  }

  // Uma consulta anterior ao bloqueio ainda aparece nesta varredura.
  // Fecha os disparos sem envio para não surgir lembrete atrasado depois de
  // desbloquear, preservando reminderSentAt como registro de envio real.
  const phone = appt.lead?.phone;
  const text = phone && !(await isPhoneBlocked(appt.tenantId, phone)) ? reminderText(appt, cfg, toSend, special) : "";
  if (!phone || !text) {
    await markSent(appt, closing, null);
    return "not_sent";
  }

  const claim = await claimReminder(dispatchKey);
  if (!claim) return "not_sent";
  const prepared: PreparedReminder = { ...draft, phone };
  const changed = await recheckReminder(prepared);
  if (changed) {
    await finishReminder(claim, "blocked", { reason: changed });
    return "not_sent";
  }
  return sendClaimed(prepared, claim, text, closing);
}

function reminderText(appt: ReminderAppointment, cfg: ScheduleConfig, toSend: ReminderRule, special: SpecialReminder | null) {
  return renderReminder(toSend.template, {
    // Contato sem nome cadastrado existe (o WhatsApp nem sempre entrega um):
    // `renderReminder` limpa o espaço e a pontuação que sobram.
    nome: appt.lead?.name?.trim() ?? "",
    data: dateInZone(appt.startsAt, cfg.timezone),
    hora: timeInZone(appt.startsAt, cfg.timezone),
    local: cfg.location,
    extras: { ...parseConversationVariables(appt.conversation?.variables), ...(toSend === special?.reminder ? { profissional: special.professional } : {}) },
  });
}

async function sendClaimed(prepared: PreparedReminder, claim: ReminderClaim, text: string, closing: number[]): Promise<Outcome> {
  const { appt, now } = prepared;
  const delivery = await deliverReminder(prepared, text);
  // Uma falha temporária de conexão não pode consumir o lembrete. Enquanto
  // a consulta ainda não começou, a próxima varredura tenta novamente.
  if (delivery.kind === "not_sent") {
    await finishReminder(claim, "blocked", { provider: delivery.provider, reason: delivery.reason });
    return "not_sent";
  }
  const { provider } = delivery;
  if (delivery.kind === "unconfirmed") {
    await finishReminder(claim, "unknown", { provider, reason: "O WhatsApp não confirmou o envio. Confira antes de tentar novamente." });
    return "not_sent";
  }
  const { messageId } = delivery;
  if (!messageId) {
    await finishReminder(claim, "unknown", { provider, reason: "O WhatsApp respondeu sem identificar a mensagem. Confira o envio." });
    return "not_sent";
  }
  await finishReminder(claim, "sent", { provider, messageId, conversationId: appt.conversationId ?? undefined, acceptedAt: now });

  // A mensagem entra na conversa como fala do agente. É isso que faz a
  // resposta do paciente ("não vou poder") cair no `runAgentTurn` normal,
  // com o contexto da consulta vindo de `recognizeExisting` — cancelar e
  // reagendar já existem, o lembrete só precisa abrir a porta.
  if (appt.conversationId) {
    const savedMessage = await prisma.message.create({
      data: { conversationId: appt.conversationId, role: "assistant", content: delivery.text, whatsappMessageId: messageId },
    });
    await recordMessageContext(appt.tenantId, savedMessage?.id, "contact_reminder");
  }
  await markSent(appt, closing, now);
  return "sent";
}

/**
 * Fecha os disparos indicados, preservando os que já estavam marcados.
 *
 * `sentAt` só é gravado quando uma mensagem de fato saiu: a tela mostra
 * "lembrete enviado há X" a partir dele, e um disparo fechado sem envio
 * (consulta já passada, contato sem telefone) faria essa frase mentir.
 */
async function markSent(
  appt: { id: string; tenantId: string; remindersSent: number[] },
  closing: number[],
  sentAt: Date | null,
) {
  await prisma.appointment.update({
    where: { id: appt.id, tenantId: appt.tenantId },
    data: {
      remindersSent: { set: [...new Set([...appt.remindersSent, ...closing])] },
      ...(sentAt ? { reminderSentAt: sentAt } : {}),
    },
  });
}
