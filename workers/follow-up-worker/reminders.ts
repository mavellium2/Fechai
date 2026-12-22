import { blockReminder, claimReminder, finishReminder, reminderAlreadyHandled, reminderSource, markReminderManual } from "../../src/modules/scheduling/reminder-dispatch";
import { recordMessageContext } from "../../src/modules/reports/contact-context-events";
import { Prisma } from "@prisma/client";
import { NOT_INSTAGRAM_PHONE } from "../../src/lib/contact-channel";
import { prisma } from "../../src/lib/prisma";
import { QrSendBlocked } from "../../src/modules/whatsapp/qr-limit";
import { getWhatsAppProviderForInstance } from "../../src/modules/whatsapp/meta-config";
import { findWhatsappChannel } from "../../src/modules/whatsapp/instances";
import {
  clinicorpReminderFor,
  DEFAULT_REMINDER_MINUTES,
  parseScheduleConfig,
  isReminderTypeAllowed,
  renderReminder,
  type ReminderRule,
  type ScheduleConfig,
} from "../../src/modules/scheduling/config";
import { parseReminderOverride } from "../../src/modules/scheduling/reminder-override";
import { listClinicorpAgendas, listClinicorpCategories, type ClinicorpAgendaItem } from "../../src/modules/scheduling/clinicorp";
import { tenantClinicorpBusinesses } from "../../src/modules/units/units";
import {
  MISSING_IN_CLINICORP_REASON,
  reconcileMirroredAppointments,
  reminderSkipReason,
  reminderVerdict,
  type ReconcileResult,
} from "../../src/modules/scheduling/clinicorp-reconcile";
import { clinicorpConfirmationSkip } from "../../src/modules/scheduling/clinicorp-skip";
import { loadCampaignReminderOverrides, loadReminderOverrides, loadReminderPauses } from "../../src/modules/campaigns/active";
import { activePause, pausedDue, reminderPausedBy, type ReminderPause } from "../../src/modules/campaigns/reminder-pause";
import type { CampaignRules } from "../../src/modules/campaigns/rules";
import { parseConversationVariables } from "../../src/modules/agent-engine/variables";
import { isPhoneBlocked } from "../../src/modules/whatsapp/blocklist";
import { dateInZone, dayKeyInZone, partsInZone, timeInZone, zonedTimeToUtc } from "../../src/modules/scheduling/time";
import { metaReminderParameters, outsideMetaWindow } from "../../src/modules/scheduling/meta-reminder";
import { getBroadcastConnection } from "../../src/modules/broadcasts/connection";
import { renderBroadcast } from "../../src/modules/broadcasts/template";

/**
 * Lembretes pré-consulta. Rodam no mesmo worker do follow-up (mesma varredura
 * periódica), mas é outra regra: o follow-up reage ao silêncio do lead, estes
 * reagem ao relógio da agenda.
 *
 * Uma consulta pode ter vários lembretes ("1 semana antes", "1 dia antes",
 * "2 horas antes"), e cada disparo é marcado sozinho em
 * `Appointment.remindersSent` — um booleano só calaria todos depois do
 * primeiro.
 */

type ReminderCandidate = {
  status: string;
  startsAt: Date;
  remindersSent: number[];
};

/** Instante de disparo no fuso da agenda; sem horário fixo, duração exata. */
export function reminderDueAt(startsAt: Date, rule: ReminderRule, timezone: string): Date {
  if (!rule.sendTime) return new Date(startsAt.getTime() - rule.minutesBefore * 60_000);
  const local = partsInZone(startsAt, timezone);
  const day = new Date(Date.UTC(local.year, local.month - 1, local.day - rule.minutesBefore / 1440));
  const [hour, minute] = rule.sendTime.split(":").map(Number);
  return zonedTimeToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), hour, minute, timezone);
}

/** Lembretes de dias/semanas só valem no dia local previsto, inclusive no envio manual. */
export function isReminderSendDay(startsAt: Date, rule: ReminderRule, now: Date, timezone: string): boolean {
  return rule.minutesBefore < 1440 ||
    dayKeyInZone(now, timezone) === dayKeyInZone(reminderDueAt(startsAt, rule, timezone), timezone);
}

function reminderExpiresAt(startsAt: Date, rule: ReminderRule, timezone: string): Date {
  if (rule.minutesBefore < 1440) return startsAt;
  const day = partsInZone(reminderDueAt(startsAt, rule, timezone), timezone);
  return zonedTimeToUtc(day.year, day.month, day.day + 1, 0, 0, timezone);
}

/**
 * Quais disparos estão vencidos agora, do mais distante para o mais próximo.
 *
 * A janela começa em `reminderDueAt` (antecedência exata ou horário local fixo)
 * e termina no fim do dia local previsto para lembretes de dias/semanas,
 * ou em `startsAt` para os de minutos/horas. Não recuperamos a confirmação
 * da véspera no dia da consulta, mesmo que ela ainda não tenha começado.
 * Quem ficou para trás é fechado sem enviar (ver `scanAndSendReminders`), senão
 * a mesma consulta seria reavaliada em todo ciclo para sempre.
 */
export function dueReminders(
  appt: ReminderCandidate,
  reminders: ReminderRule[],
  now: Date,
  timezone = "America/Sao_Paulo",
): ReminderRule[] {
  if (appt.status !== "scheduled") return [];
  if (appt.startsAt.getTime() <= now.getTime()) return [];
  const sent = new Set(appt.remindersSent);
  return reminders
    .filter((r) => !sent.has(r.minutesBefore))
    .filter((r) => now.getTime() >= reminderDueAt(appt.startsAt, r, timezone).getTime())
    .filter((r) => now.getTime() < reminderExpiresAt(appt.startsAt, r, timezone).getTime())
    .sort((a, b) => b.minutesBefore - a.minutesBefore);
}

/**
 * Disparos que perderam a janela: a consulta já passou, ou o horário deles
 * ficou para trás enquanto o worker estava fora. São fechados sem enviar.
 *
 * Por que fechar em vez de ignorar: `remindersSent` é o que impede reavaliar
 * a mesma consulta para sempre. E por que não enviar: "sua consulta é amanhã"
 * chegando depois da consulta é pior do que lembrete nenhum.
 */
export function staleReminders(
  appt: ReminderCandidate,
  reminders: ReminderRule[],
  now: Date,
  timezone = "America/Sao_Paulo",
): ReminderRule[] {
  const sent = new Set(appt.remindersSent);
  const pending = reminders.filter((r) => !sent.has(r.minutesBefore));
  if (appt.status !== "scheduled" || appt.startsAt.getTime() <= now.getTime()) return pending;
  return pending.filter((r) => now.getTime() >= reminderExpiresAt(appt.startsAt, r, timezone).getTime());
}

/**
 * A configuração GERAL de lembretes de cada conta: a do agente principal (o
 * que atende o WhatsApp), com `schedule_meeting` ligada.
 *
 * É a conta, e não o `agentId` gravado na consulta, que decide — a mesma regra
 * de `/agenda`, que mostra os lembretes do principal como "Do agente". Ler pelo
 * `agentId` fazia a tela prometer uma coisa e o worker fazer outra: consulta
 * marcada antes de trocar o agente do WhatsApp (ou por um agente apagado, que
 * deixa `agentId` null) seguia uma config sem lembrete, e só disparava depois
 * que alguém salvava lembretes próprios nela.
 */
export async function loadAccountScheduleConfigs(tenantId?: string): Promise<Map<string, ScheduleConfig>> {
  // A configuração dos lembretes mora na ação `schedule_meeting` (não numa
  // ação própria), e só age com a ação LIGADA — mesma regra de
  // `getActiveHandoffConfig`: config salva com a ação desligada não atua.
  const enabled = await prisma.tenantAction.findMany({
    where: { ...(tenantId === undefined ? {} : { tenantId }), key: "schedule_meeting", enabled: true, tenant: { status: "active" } },
    select: { tenantId: true, agentId: true, config: true },
  });
  if (enabled.length === 0) return new Map();

  // Mesma ordem de `resolveAgent`: é o agente que atende o WhatsApp.
  const agents = await prisma.agent.findMany({
    where: { tenantId: tenantId ?? { in: [...new Set(enabled.map((a) => a.tenantId))] }, archived: false },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    select: { id: true, tenantId: true },
  });
  const primaryByTenant = new Map<string, string>();
  for (const agent of agents) {
    if (!primaryByTenant.has(agent.tenantId)) primaryByTenant.set(agent.tenantId, agent.id);
  }

  return new Map(
    enabled
      .filter((a) => primaryByTenant.get(a.tenantId) === a.agentId)
      .map((a) => [a.tenantId, parseScheduleConfig(a.config)]),
  );
}

/**
 * Os lembretes que valem para esta consulta: os dela; senão os da campanha em
 * vigor do lead (desligados ou personalizados); senão os gerais da conta.
 *
 * O override da consulta vence a campanha: é a escolha explícita de alguém da
 * equipe para AQUELA consulta. A campanha só substitui o padrão da conta.
 */
export function remindersFor(
  appt: { reminderOverride: unknown },
  cfg: Pick<ScheduleConfig, "reminderEnabled" | "reminders">,
  campaign?: Pick<CampaignRules, "reminders" | "customReminders"> | null,
): ReminderRule[] {
  const override = parseReminderOverride(appt.reminderOverride);
  // Lista vazia no override é uma escolha ("esta consulta não recebe
  // lembrete"), diferente de não ter override. Por isso `!== null`, e não
  // um `||` que trataria vazio como ausente.
  if (override !== null) return override;
  if (campaign?.reminders === "off") return [];
  if (campaign?.reminders === "custom") return campaign.customReminders;
  return cfg.reminderEnabled ? cfg.reminders : [];
}

type ReminderTarget = {
  tenantId: string;
  id: string;
  startsAt: Date;
  appointmentWhere: Prisma.AppointmentWhereInput;
  operation: "send" | "manual";
  userId: string;
};

const syncedOrLocal = {
  OR: [{ clinicorpSync: null }, { clinicorpSync: { state: "synced" }, clinicorpAppointmentId: { not: null } }],
} satisfies Prisma.AppointmentWhereInput;

async function readClinicorpReminderDay(tenantId: string, day: string, timezone: string, fresh = false) {
  const businesses = await tenantClinicorpBusinesses(tenantId);
  const [agenda, categories] = await Promise.all([
    listClinicorpAgendas(tenantId, day, day, timezone, businesses, { fresh }),
    listClinicorpCategories(tenantId),
  ]);
  if (agenda.status !== "ok") return null;
  return {
    items: new Map(agenda.items.map((item) => [item.id, item])),
    categories: new Map(categories.ok ? categories.data.map((category) => [category.id, category.name]) : []),
  };
}

function clinicorpCategory(item: ClinicorpAgendaItem, categories: Map<string, string>) {
  return item.categoryId ? categories.get(item.categoryId) : item.category;
}

export async function scanAndSendReminders(now: Date = new Date(), target?: ReminderTarget) {
  const configByTenant = await loadAccountScheduleConfigs(target?.tenantId);
  if (configByTenant.size === 0) return { scanned: 0, sent: 0 };

  // Teto da busca: a maior antecedência configurada. Sem ele, a varredura
  // carregaria a agenda inteira do ano para descartar quase tudo em memória.
  // Uma consulta pode ter override próprio mais distante que o do agente, por
  // isso o teto considera os dois.
  // Campanha em vigor que desliga ou troca os lembretes dos leads dela. Os
  // lembretes desligados não são marcados como enviados: ficam suspensos e
  // voltam a ser avaliados quando a campanha termina (os que venceram nesse
  // meio-tempo são fechados como sempre, sem envio).
  const campaignRules = await loadReminderOverrides([...configByTenant.keys()], now).catch((err) => {
    console.error("[lembretes] campanhas indisponíveis; sem enviar a leads de campanha nesta volta", err);
    return null;
  });
  // Campanha que pausa os lembretes da conta inteira (`reminder-pause.ts`).
  // Sem conseguir ler, esta volta não envia nada; o envio explícito passa.
  const pauses: Map<string, ReminderPause[]> | null = target
    ? new Map()
    : await loadReminderPauses([...configByTenant.keys()], now).catch((err) => {
        console.error("[lembretes] pausas de campanha indisponíveis; sem enviar nesta volta", err);
        return null;
      });
  const configuredRules = [...configByTenant.values()]
    .filter((cfg) => cfg.reminderEnabled)
    .flatMap((cfg) => cfg.reminders)
    .concat([...(campaignRules?.values() ?? [])].flatMap((rules) => rules.customReminders));
  // Um horário fixo na véspera pode cair quase um dia antes do instante
  // "24 horas antes"; inclua essa margem na busca sem carregar o ano inteiro.
  const maxLeadMinutes = Math.max(0, ...configuredRules.map((r) =>
    r.minutesBefore + (r.sendTime ? 1440 : 0),
  ), [...configByTenant.values()].some((cfg) => cfg.reminderEnabled && cfg.clinicorpReminderRule?.enabled)
    ? 2 * DEFAULT_REMINDER_MINUTES : 0);

  // O Clinicorp pode ter remarcado ou cancelado o que o fechai espelhou lá. Isso
  // é conferido ANTES de ler as consultas, para o lembrete sair com o horário
  // de agora (`clinicorp-reconcile.ts`). Envio explícito de uma consulta só
  // (`target`) é escolha de uma pessoa e não espera essa conferência.
  const reconciled = new Map<string, ReconcileResult>();
  if (!target) {
    for (const [tenantId, cfg] of configByTenant) {
      reconciled.set(tenantId, await reconcileMirroredAppointments(tenantId, cfg.timezone, now));
    }
  }

  const tenantFilter = target?.tenantId ?? { in: [...configByTenant.keys()] };
  const targetFilters = target ? [{ id: target.id, startsAt: target.startsAt }, target.appointmentWhere] : [];
  const appointments = await prisma.appointment.findMany({
    where: {
      // Pela conta, não pelo `agentId`: ver `loadAccountScheduleConfigs`.
      tenantId: tenantFilter,
      status: "scheduled",
      // Não envie uma confirmação por WhatsApp enquanto a criação externa
      // ainda estiver sendo concluída ou tiver sido recusada.
      AND: [syncedOrLocal, ...targetFilters],
      startsAt: { gte: now },
      // Conversa de teste não recebe lembrete: o sandbox usa telefone
      // sintético, mesma regra do follow-up e do grupo de handoff.
      lead: { isTest: false, phone: NOT_INSTAGRAM_PHONE },
      ...(target ? {} : { OR: [
        { startsAt: { lte: new Date(now.getTime() + maxLeadMinutes * 60_000) } },
        // Consulta com lembretes próprios: a antecedência dela pode ser maior
        // que qualquer uma do agente, então não cabe no teto acima.
        { reminderOverride: { not: Prisma.DbNull } },
      ] }),
    },
    include: {
      // A consulta marcada à mão não guarda `conversationId`: o canal do
      // paciente também vem da conversa do lead.
      lead: { include: { conversation: { select: { whatsappProvider: true, whatsappInstanceId: true, lastInboundAt: true } } } },
      conversation: { select: { variables: true, whatsappProvider: true, whatsappInstanceId: true, lastInboundAt: true } },
    },
  });

  // Consultas que já passaram e ainda tinham disparo pendente: fechar sem
  // enviar nada. É o caso do worker que ficou fora do ar — a janela passou
  // junto com a consulta, e avisar agora seria pior do que não avisar.
  // Fechar (em vez de ignorar) é o que impede reavaliá-las em todo ciclo.
  const overdue = await prisma.appointment.findMany({
    where: {
      tenantId: tenantFilter,
      ...(target ? { AND: targetFilters } : {}),
      status: "scheduled",
      startsAt: { lt: now },
    },
    select: { id: true, tenantId: true, leadId: true, remindersSent: true, reminderOverride: true, startsAt: true, status: true },
  });
  for (const appt of overdue) {
    const cfg = configByTenant.get(appt.tenantId);
    if (!cfg) continue;
    if (campaignRules === null && appt.leadId) continue;
    const campaign = appt.leadId ? campaignRules?.get(appt.leadId) : undefined;
    const pending = staleReminders(appt, remindersFor(appt, cfg, campaign), now, cfg.timezone);
    if (pending.length === 0) continue;
    await markSent(appt, pending.map((r) => r.minutesBefore), null);
  }

  let sent = 0;
  const clinicorpDays = new Map<string, ReturnType<typeof readClinicorpReminderDay>>();

  for (const appt of appointments) {
    const cfg = configByTenant.get(appt.tenantId);
    if (!cfg) continue;

    // Sem conseguir ler as campanhas, não arrisca mandar lembrete que a
    // campanha desligou: espera a próxima volta (o envio explícito passa).
    if (campaignRules === null && appt.leadId && !target) continue;
    // Pausa da conta: nada sai, nem é marcado — o que vencer nela perde a
    // janela e é fechado sem envio depois, como qualquer disparo atrasado.
    if (pauses === null) continue;
    const tenantPauses = pauses.get(appt.tenantId) ?? [];
    if (activePause(tenantPauses, now)) continue;
    const campaign = !target && appt.leadId ? campaignRules?.get(appt.leadId) : undefined;
    const generalRules = remindersFor(appt, cfg, campaign);
    const specialConfig = cfg.reminderEnabled ? cfg.clinicorpReminderRule : undefined;
    let remote: ClinicorpAgendaItem | undefined;
    let special: ReturnType<typeof clinicorpReminderFor> = null;
    if (appt.clinicorpAppointmentId && specialConfig?.enabled && parseReminderOverride(appt.reminderOverride) === null &&
        campaign?.reminders !== "off" && campaign?.reminders !== "custom" &&
        partsInZone(appt.startsAt, cfg.timezone).weekday === specialConfig.weekday &&
        (target || isReminderSendDay(appt.startsAt, {
          minutesBefore: DEFAULT_REMINDER_MINUTES, sendTime: specialConfig.sendTime, template: specialConfig.template,
        }, now, cfg.timezone))) {
      const day = dayKeyInZone(appt.startsAt, cfg.timezone);
      const cacheKey = `${appt.tenantId}:${day}`;
      let reading = clinicorpDays.get(cacheKey);
      if (!reading) {
        reading = readClinicorpReminderDay(appt.tenantId, day, cfg.timezone).catch(() => null);
        clinicorpDays.set(cacheKey, reading);
      }
      const clinicorpDay = await reading;
      remote = clinicorpDay?.items.get(appt.clinicorpAppointmentId);
      if (!clinicorpDay || !remote || remote.canceled || remote.startsAt.getTime() !== appt.startsAt.getTime()) continue;
      special = clinicorpReminderFor(cfg, remote, clinicorpCategory(remote, clinicorpDay.categories));
    }
    // A regra do Clinicorp tem público próprio e ocupa o mesmo disparo da véspera.
    const generalAllowed = isReminderTypeAllowed(cfg, appt.serviceType);
    if (!special && !generalAllowed) continue;
    const rules = special ? [special.reminder, ...(generalAllowed
      ? generalRules.filter((rule) => rule.minutesBefore !== DEFAULT_REMINDER_MINUTES) : [])] : generalRules;
    if (rules.length === 0) continue;

    const expired = staleReminders(appt, rules, now, cfg.timezone).map((r) => r.minutesBefore);
    // O disparo que venceu durante a pausa não sai depois que ela acaba.
    const dueNow = dueReminders(target ? { ...appt, remindersSent: [] } : appt, rules, now, cfg.timezone)
      .filter((r) => !pausedDue(tenantPauses, reminderDueAt(appt.startsAt, r, cfg.timezone)));
    const available = target?.operation === "send"
      ? rules.filter((r) => isReminderSendDay(appt.startsAt, r, now, cfg.timezone)) : rules;
    const due = target && !dueNow.length ? available : dueNow;
    if (due.length === 0) {
      if (expired.length) await markSent(appt, expired, null);
      if (target?.operation === "send") return { scanned: appointments.length, sent, reason: "outside_window" as const };
      continue;
    }

    // Vários disparos vencidos de uma vez (worker parado, ou dois lembretes
    // muito próximos): manda só o MAIS PRÓXIMO da consulta e fecha os outros.
    // Três mensagens seguidas dizendo "é daqui a uma semana / é amanhã / é em
    // duas horas" chegariam juntas, todas desatualizadas menos a última.
    const [toSend] = [...due].sort((a, b) => target && !dueNow.length ? b.minutesBefore - a.minutesBefore : a.minutesBefore - b.minutesBefore);
    const selectedSpecial = toSend === special?.reminder ? special : null;
    if (target && appt.remindersSent.includes(toSend.minutesBefore)) continue;
    const closing = [...new Set([
      ...expired,
      ...(target && !dueNow.length ? [toSend.minutesBefore] : due.map((r) => r.minutesBefore)),
    ])];
    const dispatchKey = { tenantId: appt.tenantId, sourceKey: reminderSource(appt.id, appt.clinicorpAppointmentId), startsAt: appt.startsAt, minutesBefore: toSend.minutesBefore };
    // Consulta espelhada no Clinicorp: só lembra o que a leitura de agora
    // confirma. Sem conseguir conferir, espera a próxima volta (a janela do
    // lembrete dura o dia); ausente de lá, o motivo fica visível na agenda.
    if (!target && appt.clinicorpAppointmentId) {
      const verdict = reminderVerdict(reconciled.get(appt.tenantId), appt.id);
      if (verdict === "wait") continue;
      if (verdict === "missing") { await blockReminder(dispatchKey, MISSING_IN_CLINICORP_REASON); continue; }
      // Remarcou, desmarcou ou faltou no Clinicorp: não confirma.
      const skip = reminderSkipReason(reconciled.get(appt.tenantId), appt.id);
      if (skip) { await blockReminder(dispatchKey, skip); continue; }
    }
    const handled = await reminderAlreadyHandled(dispatchKey);
    if (handled) { await markSent(appt, closing, handled.acceptedAt); continue; }
    if (target?.operation === "manual") {
      if (await markReminderManual(dispatchKey, target.userId)) await markSent(appt, closing, null);
      continue;
    }



    if (!appt.lead?.phone) {
      await markSent(appt, closing, null);
      continue;
    }

    // Uma consulta anterior ao bloqueio ainda aparece nesta varredura.
    // Fecha os disparos sem envio para não surgir lembrete atrasado depois de
    // desbloquear, preservando reminderSentAt como registro de envio real.
    if (await isPhoneBlocked(appt.tenantId, appt.lead.phone)) {
      await markSent(appt, closing, null);
      continue;
    }

    const text = renderReminder(toSend.template, {
      // Contato sem nome cadastrado existe (o WhatsApp nem sempre entrega um):
      // `renderReminder` limpa o espaço e a pontuação que sobram.
      nome: appt.lead.name?.trim() ?? "",
      data: dateInZone(appt.startsAt, cfg.timezone),
      hora: timeInZone(appt.startsAt, cfg.timezone),
      local: cfg.location,
      extras: { ...parseConversationVariables(appt.conversation?.variables), ...(selectedSpecial ? { profissional: selectedSpecial.professional } : {}) },
    });
    if (!text) {
      await markSent(appt, closing, null);
      continue;
    }

    const claim = await claimReminder(dispatchKey);
    if (!claim) continue;
    const currentConfig = (await loadAccountScheduleConfigs(appt.tenantId)).get(appt.tenantId);
    const currentAppointment = await prisma.appointment.findFirst({
      where: { id: appt.id, tenantId: appt.tenantId, status: "scheduled", startsAt: appt.startsAt,
        lead: { isTest: false, phone: NOT_INSTAGRAM_PHONE }, AND: [syncedOrLocal, ...targetFilters] },
      include: { lead: true },
    });
    if (!currentConfig || JSON.stringify(currentConfig) !== JSON.stringify(cfg) || !currentAppointment ||
        currentAppointment.leadId !== appt.leadId ||
        currentAppointment.lead?.phone !== appt.lead.phone || currentAppointment.clinicorpAppointmentId !== appt.clinicorpAppointmentId ||
        JSON.stringify(currentAppointment.reminderOverride) !== JSON.stringify(appt.reminderOverride) ||
        currentAppointment.serviceType !== appt.serviceType || await isPhoneBlocked(appt.tenantId, appt.lead.phone)) {
      await finishReminder(claim, "blocked", { reason: "A configuração ou a consulta mudou. Confira os dados antes do envio." });
      continue;
    }
    if (remote) {
      const day = dayKeyInZone(appt.startsAt, cfg.timezone);
      const verifiedDay = await readClinicorpReminderDay(appt.tenantId, day, cfg.timezone, true).catch(() => null);
      const verified = verifiedDay?.items.get(remote.id);
      if (!verifiedDay || !verified || verified.canceled || verified.startsAt.getTime() !== remote.startsAt.getTime() ||
          verified.professionalId !== remote.professionalId || verified.categoryId !== remote.categoryId ||
          verified.category !== remote.category ||
          JSON.stringify(clinicorpReminderFor(cfg, verified, clinicorpCategory(verified, verifiedDay.categories))) !== JSON.stringify(special)) {
        await finishReminder(claim, "blocked", { reason: "A consulta mudou ou não pôde ser conferida no Clinicorp." });
        continue;
      }
      const verifiedSkip = clinicorpConfirmationSkip(verified);
      if (verifiedSkip) { await finishReminder(claim, "blocked", { reason: verifiedSkip }); continue; }
    }
    if (!target && appt.leadId && parseReminderOverride(appt.reminderOverride) === null) {
      // A conta e a consulta podem estar intactas mesmo se a regra da campanha
      // mudou depois que a varredura começou. Releia antes de enviar.
      const latest = await loadCampaignReminderOverrides([appt.tenantId], now, { leadId: appt.leadId })
        .catch(() => null);
      const currentCampaign = latest?.get(appt.leadId);
      if (!latest || (special && (currentCampaign?.reminders === "off" || currentCampaign?.reminders === "custom")) ||
          JSON.stringify(remindersFor(appt, cfg, currentCampaign)) !== JSON.stringify(generalRules)) {
        await finishReminder(claim, "blocked", { reason: "A regra de lembretes da campanha mudou ou não pôde ser conferida." });
        continue;
      }
    }
    if (!target) {
      // A pausa pode ter sido ligada depois que a varredura começou: releia.
      const latestPauses = await loadReminderPauses([appt.tenantId], now).catch(() => null);
      const pause = latestPauses
        ? reminderPausedBy(latestPauses.get(appt.tenantId) ?? [], reminderDueAt(appt.startsAt, toSend, cfg.timezone), now)
        : null;
      if (!latestPauses || pause) {
        await finishReminder(claim, "blocked", {
          reason: pause ? `Lembretes pausados pela campanha ${pause.name}.` : "A pausa de lembretes das campanhas não pôde ser conferida.",
        });
        continue;
      }
    }
    let keyId: string | null = null;
    let delivered = false;
    let sentProvider: string | undefined;
    let sentText = text;
    let blockedReason = "O canal do paciente está desconectado ou não foi configurado.";
    {
      // Pelo número em que o paciente escreveu: com as duas conexões, a dele
      // fora do ar espera (o disparo não é consumido), não troca de número.
      const instance = await findWhatsappChannel(
        appt.tenantId,
        appt.conversation?.whatsappProvider ?? appt.lead?.conversation?.whatsappProvider,
        appt.conversation?.whatsappInstanceId ?? appt.lead?.conversation?.whatsappInstanceId,
      );
      if (instance?.externalId) {
        try {
          const provider = getWhatsAppProviderForInstance(instance);
          if (provider.isConfigured()) {
            const lastInboundAt = appt.conversation?.lastInboundAt ?? appt.lead?.conversation?.lastInboundAt;
            if (instance.provider === "meta" && outsideMetaWindow(lastInboundAt, now)) {
              // Fora das 24h a Meta só aceita template aprovado; texto livre
              // seria recusado. Sem template (ou com dado faltando) não envia.
              const template = selectedSpecial ? selectedSpecial.metaTemplate : cfg.metaReminderTemplate;
              const parameters = template ? metaReminderParameters(template, {
                nome: appt.lead.name?.trim() ?? "",
                data: dateInZone(appt.startsAt, cfg.timezone),
                hora: timeInZone(appt.startsAt, cfg.timezone),
                local: cfg.location,
                profissional: selectedSpecial?.professional,
              }) : null;
              const connection = template && parameters
                ? await getBroadcastConnection(appt.tenantId, instance.metaPhoneNumberId ?? instance.externalId)
                : null;
              if (template && parameters && connection) {
                keyId = await connection.provider.sendBroadcastTemplate(appt.lead.phone, template, parameters);
                sentText = renderBroadcast(template, parameters);
                delivered = true;
                sentProvider = instance.provider;
              } else {
                blockedReason = !template
                  ? "Fora da janela de 24h da Meta: escolha um template aprovado em Lembretes."
                  : "Fora da janela de 24h da Meta: o template precisa do nome do contato e do local preenchidos.";
              }
            } else {
              keyId = await provider.sendMessage(instance.externalId, appt.lead.phone, text);
              delivered = true;
              sentProvider = instance.provider;
            }
          }
        } catch (error) {
          if (error instanceof QrSendBlocked) {
            await finishReminder(claim, "blocked", { provider: instance.provider, reason: error.message });
            continue;
          }
          console.error("[lembrete] envio não confirmado", error);
          await finishReminder(claim, "unknown", { provider: instance.provider, reason: "O WhatsApp não confirmou o envio. Confira antes de tentar novamente." });
        }
      }
    }

    // Uma falha temporária de conexão não pode consumir o lembrete. Enquanto
    // a consulta ainda não começou, a próxima varredura tenta novamente.
    if (!delivered) {
      await finishReminder(claim, "blocked", { reason: blockedReason });
      continue;
    }
    if (!keyId) { await finishReminder(claim, "unknown", { provider: sentProvider, reason: "O WhatsApp respondeu sem identificar a mensagem. Confira o envio." }); continue; }
    await finishReminder(claim, "sent", { provider: sentProvider, messageId: keyId, conversationId: appt.conversationId ?? undefined, acceptedAt: now });

    // A mensagem entra na conversa como fala do agente. É isso que faz a
    // resposta do paciente ("não vou poder") cair no `runAgentTurn` normal,
    // com o contexto da consulta vindo de `recognizeExisting` — cancelar e
    // reagendar já existem, o lembrete só precisa abrir a porta.
    if (appt.conversationId) {
      const savedMessage = await prisma.message.create({
        data: {
          conversationId: appt.conversationId,
          role: "assistant",
          content: sentText,
          whatsappMessageId: keyId ?? undefined,
        },
      });
      await recordMessageContext(appt.tenantId, savedMessage?.id, "contact_reminder");
    }
    await markSent(appt, closing, now);
    sent++;
  }

  return { scanned: appointments.length, sent };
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
