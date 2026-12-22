import { blockReminder, claimReminder, finishReminder, markReminderManual, reminderAlreadyHandled, type ReminderClaim, type ReminderKey } from "../../src/modules/scheduling/reminder-dispatch";
import { loadCampaignReminderOverrides, loadReminderPauses } from "../../src/modules/campaigns/active";
import { activePause, pausedDue, type ReminderPause } from "../../src/modules/campaigns/reminder-pause";
import { recordMessageContext } from "../../src/modules/report-events/message-purpose";
import { prisma } from "../../src/lib/prisma";
import { logProtectedFailure } from "../../src/lib/protected-log";
import {
  CLINICORP_UNNAMED_PATIENT,
  listClinicorpAgendas,
  listClinicorpCategories,
  type ClinicorpAgendaItem,
} from "../../src/modules/scheduling/clinicorp";
import { clinicorpConfirmationSkip } from "../../src/modules/scheduling/clinicorp-skip";
import { clinicorpReminderFor, DEFAULT_REMINDER_MINUTES, isReminderTypeAllowed, renderReminder, type ReminderRule, type ScheduleConfig } from "../../src/modules/scheduling/config";
import { metaReminderParameters } from "../../src/modules/scheduling/meta-reminder";
import { dateInZone, dayKeyInZone, timeInZone } from "../../src/lib/time";
import { broadcastPhoneVariants, normalizeBroadcastPhone } from "../../src/modules/whatsapp/phone";
import { renderBroadcast } from "../../src/modules/whatsapp/template";
import { getOrCreateConversation } from "../../src/modules/crm/conversation";
import { parseConversationVariables } from "../../src/modules/crm/variables";
import { isPhoneBlocked } from "../../src/modules/whatsapp/blocklist";
import { QrSendBlocked } from "../../src/modules/whatsapp/qr-limit";
import { listWhatsappChannels, pickWhatsappChannel, setConversationChannel } from "../../src/modules/whatsapp/instances";
import { tenantClinicorpBusinesses } from "../../src/modules/units/units";
import { channelsFor, chooseClinicorpReminderChannel, type Channel, type Channels } from "./clinicorp-channels";
import { loadAccountScheduleConfigs } from "./reminder-config";
import { pauseBlockReason } from "./reminder-recheck";
import { dueReminders, isReminderSendDay, reminderDueAt, staleReminders } from "./reminder-rules";

/**
 * O telefone do Clinicorp no formato do WhatsApp, ou null.
 *
 * O Clinicorp é brasileiro e guarda o número como a recepção digitou:
 * "14991406457", "+55 14 98187-2315", "(14) 9…". Dez ou onze dígitos são DDD +
 * número, e ganham o 55 — é a única suposição, e só vale porque o sistema é de
 * clínicas no Brasil. O resto passa pela mesma validação dos Disparos.
 */
export function clinicorpWhatsappPhone(raw: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "").replace(/^0+/, "");
  return normalizeBroadcastPhone(digits.length === 10 || digits.length === 11 ? `55${digits}` : digits);
}

type ConfirmationOptions = {
  now?: Date;
  channels?: Channels;
  category?: string | null;
  /** Só quando alguém da equipe escolheu a consulta na agenda. */
  operation?: "send" | "manual";
  userId?: string;
  pauses?: readonly ReminderPause[];
  businessIds?: (string | null)[];
};
type Result = { sent: boolean; reason: string; detail?: string };
type Rules = ReturnType<typeof confirmationRules>;
/** O que já foi fechado para esta consulta. Remarcada lá, o registro antigo deixa de valer. */
type History = { already: number[]; moved: boolean };
type Confirmation = {
  tenantId: string; item: ClinicorpAgendaItem; cfg: ScheduleConfig; now: Date; options: ConfirmationOptions;
  rules: Rules; history: History; phone: string | null; phones: string[];
};
type Due = { toSend: ReminderRule; closing: number[]; key: ReminderKey };

const notSent = (reason: string): Result => ({ sent: false, reason });
const refuse = async (key: ReminderKey, reason: string, message: string): Promise<Result> => {
  await blockReminder(key, message);
  return notSent(reason);
};

async function resolveCategory(tenantId: string, item: ClinicorpAgendaItem, given: string | null | undefined) {
  if (given !== undefined) return given;
  if (!item.categoryId) return item.category;
  const fetched = await listClinicorpCategories(tenantId);
  return fetched.ok ? fetched.data.find((c) => c.id === item.categoryId)?.name : null;
}

function confirmationRules(cfg: ScheduleConfig, item: ClinicorpAgendaItem, category: string | null | undefined) {
  const special = clinicorpReminderFor(cfg, item, category);
  const qrCategoryAllowed = !cfg.clinicorpQrEnabled || Boolean(item.categoryId && cfg.clinicorpReminderCategoryIds.includes(item.categoryId));
  const generalAllowed = isReminderTypeAllowed(cfg, category) && qrCategoryAllowed;
  const reminders = special ? [special.reminder, ...(generalAllowed
    ? cfg.reminders.filter((rule) => rule.minutesBefore !== DEFAULT_REMINDER_MINUTES) : [])] : cfg.reminders;
  return { special, qrCategoryAllowed, generalAllowed, reminders };
}

/** Qual disparo sai agora e quais fecham com ele. Pura. */
function planConfirmation(startsAt: Date, reminders: ReminderRule[], already: number[], now: Date, timezone: string, operation?: "send" | "manual") {
  const expired = staleReminders({ status: "scheduled", startsAt, remindersSent: already }, reminders, now, timezone)
    .map((r) => r.minutesBefore);
  const due = dueReminders({ status: "scheduled", startsAt, remindersSent: operation ? [] : already }, reminders, now, timezone);
  // Envio explícito pode antecipar o horário, mas nunca mudar o dia do modelo.
  // Registrar algo já tratado pela equipe não envia mensagem e preserva esse registro.
  const available = operation === "send" ? reminders.filter((r) => isReminderSendDay(startsAt, r, now, timezone)) : reminders;
  const anticipated = Boolean(operation) && !due.length;
  const [toSend] = [...(anticipated ? available : due)]
    .sort((a, b) => anticipated ? b.minutesBefore - a.minutesBefore : a.minutesBefore - b.minutesBefore) as (ReminderRule | undefined)[];
  const closing = [...new Set([...expired, ...(due.length ? due.map((r) => r.minutesBefore) : toSend ? [toSend.minutesBefore] : [])])];
  return { expired, toSend, closing };
}

/**
 * O Clinicorp identifica o contato pelo telefone, não por um lead local.
 * Se as variantes têm cadastros separados, confira a campanha em todos eles.
 * Lembretes desligados ou próprios da campanha: a confirmação automática não
 * sai (os personalizados valem para as consultas do fechai). Não bloqueia: ao
 * fim da campanha volta a valer.
 */
async function campaignBlocks({ tenantId, now, options, phones }: Confirmation): Promise<boolean> {
  if (options.operation || !phones.length) return false;
  return loadCampaignReminderOverrides([tenantId], now, { phones }).then((rules) => rules.size > 0).catch(() => true);
}

/**
 * Pausa da conta (campanha): nada sai durante ela, e o disparo que venceu
 * nela não sai depois. Nada é marcado: perde a janela e fecha sem envio.
 */
async function pausedByCampaign(tenantId: string, given: readonly ReminderPause[] | undefined, now: Date, dueAt: Date | undefined): Promise<boolean> {
  const pauses = given ?? (await loadReminderPauses([tenantId], now)).get(tenantId) ?? [];
  return Boolean(activePause(pauses, now) || (dueAt && pausedDue(pauses, dueAt)));
}

/** Mesmo caminho para o worker e para a ação manual de uma consulta. */
export async function sendClinicorpConfirmation(
  tenantId: string, item: ClinicorpAgendaItem, cfg: ScheduleConfig, options: ConfirmationOptions = {},
): Promise<Result> {
  const now = options.now ?? new Date();
  const { operation } = options;
  if (item.canceled || item.startsAt <= now || !cfg.reminderEnabled || !cfg.reminders.length) return notSent("inactive");
  const rules = confirmationRules(cfg, item, await resolveCategory(tenantId, item, options.category));
  const history = await readHistory(tenantId, item);
  const { already } = history;
  const { expired, toSend, closing } = planConfirmation(item.startsAt, rules.reminders, already, now, cfg.timezone, operation);
  if (!operation && await pausedByCampaign(tenantId, options.pauses, now, toSend && reminderDueAt(item.startsAt, toSend, cfg.timezone))) {
    return notSent("paused");
  }
  const phone = clinicorpWhatsappPhone(item.phone);
  const confirmation: Confirmation = { tenantId, item, cfg, now, options, rules, history, phone, phones: phone ? broadcastPhoneVariants(phone) : [] };
  if ((toSend || expired.length) && await campaignBlocks(confirmation)) return notSent("campaign");
  if (!toSend) {
    if (expired.length) await markSent(tenantId, item, history, expired, null);
    return notSent(operation === "send" ? "outside_window" : already.length ? "handled" : "waiting");
  }
  if (already.includes(toSend.minutesBefore)) return notSent("handled");
  const key: ReminderKey = { tenantId, sourceKey: `clinicorp:${item.id}`, startsAt: item.startsAt, minutesBefore: toSend.minutesBefore };
  return dispatchConfirmation(confirmation, { toSend, closing, key });
}

async function readHistory(tenantId: string, item: ClinicorpAgendaItem): Promise<History> {
  const legacy = await prisma.clinicorpReminder.findUnique({ where: { tenantId_clinicorpAppointmentId: { tenantId, clinicorpAppointmentId: item.id } } });
  const moved = Boolean(legacy && legacy.startsAt.getTime() !== item.startsAt.getTime());
  return { already: legacy && !moved ? legacy.remindersSent : [], moved };
}

const findContact = (tenantId: string, phones: string[]) => prisma.lead.findFirst({ where: { tenantId, phone: { in: phones } },
  select: { id: true, phone: true, isTest: true, conversation: { select: { id: true, lastInboundAt: true, followUpReason: true, variables: true, whatsappProvider: true, whatsappInstanceId: true } } } });
type Contact = Awaited<ReturnType<typeof findContact>>;

async function dispatchConfirmation(confirmation: Confirmation, due: Due): Promise<Result> {
  const { tenantId, item, options, rules, history, phone, phones } = confirmation;
  const { toSend, closing, key } = due;
  // Remarcou, desmarcou ou faltou: nada sai, e o motivo fica na agenda.
  // Registrar que a equipe já tratou continua possível.
  const patientSkip = options.operation === "manual" ? null : clinicorpConfirmationSkip(item);
  if (patientSkip) return { ...(await refuse(key, "patient", patientSkip)), detail: patientSkip };
  if (toSend !== rules.special?.reminder && !rules.generalAllowed) {
    return refuse(key, "type", "Esta consulta não tem uma categoria autorizada para confirmação.");
  }
  if (await reminderAlreadyHandled(key)) return notSent("handled");
  if (!phone || await isPhoneBlocked(tenantId, phone)) return refuse(key, "phone", "Telefone inválido ou contato bloqueado.");
  const known = await findContact(tenantId, phones);
  if (known?.isTest || known?.conversation?.followUpReason === "stop") {
    return refuse(key, "stop", "Conversa de teste ou contato que pediu para parar.");
  }
  if (options.operation === "manual") {
    if (!(await markReminderManual(key, options.userId ?? ""))) return notSent("busy");
    await markSent(tenantId, item, history, closing, null);
    return notSent("manual");
  }
  const channel = await confirmationChannel(confirmation, toSend, known);
  if (!channel) return refuse(key, "channel", "Conecte o canal do paciente ou habilite as confirmações do Clinicorp pelo QR.");
  if (channel.kind === "evolution" && !rules.qrCategoryAllowed) {
    return refuse(key, "type", "Esta consulta não tem uma categoria autorizada para confirmação pelo QR.");
  }
  const message = composeMessage(confirmation, toSend, channel, known);
  if (!message.text) return refuse(key, "text", "Preencha os dados exigidos pela mensagem de confirmação.");

  const claim = await claimReminder(key);
  if (!claim) return notSent("busy");
  const changed = await recheckConfirmation(confirmation, phone, toSend, channel);
  if (changed) {
    await finishReminder(claim, "blocked", { reason: changed.message });
    return { ...notSent(changed.reason), ...(changed.reason === "patient" && { detail: changed.message }) };
  }
  return sendClaimed(confirmation, { special: toSend === rules.special?.reminder, claim, closing, phone, channel, known, message });
}

async function confirmationChannel({ tenantId, cfg, options, rules }: Confirmation, toSend: ReminderRule, known: Contact) {
  // Paciente que já conversa por um número: os canais são os daquela linha (SEG-07).
  const instanceId = known?.conversation?.whatsappInstanceId ?? null;
  const channels = instanceId ? await channelsFor(tenantId, cfg, instanceId) : options.channels ?? await channelsFor(tenantId, cfg);
  if (!channels) return null;
  const template = toSend === rules.special?.reminder ? rules.special.metaTemplate : cfg.metaReminderTemplate;
  const available = { ...channels, meta: channels.meta && template ? { ...channels.meta, template } : undefined };
  return chooseClinicorpReminderChannel(available, known?.conversation, cfg.clinicorpQrEnabled);
}

const patientName = (item: ClinicorpAgendaItem) => item.patientName === CLINICORP_UNNAMED_PATIENT ? "" : item.patientName;

function composeMessage({ item, cfg, rules }: Confirmation, toSend: ReminderRule, channel: Channel, known: Contact): { text: string; parameters: string[] | null } {
  const professional = toSend === rules.special?.reminder ? rules.special.professional : undefined;
  const values = { nome: patientName(item), data: dateInZone(item.startsAt, cfg.timezone), hora: timeInZone(item.startsAt, cfg.timezone),
    local: cfg.location, profissional: professional };
  if (channel.kind === "meta") {
    const parameters = metaReminderParameters(channel.template, values);
    return { text: parameters ? renderBroadcast(channel.template, parameters) : "", parameters };
  }
  const extras = { ...parseConversationVariables(known?.conversation?.variables), ...(professional === undefined ? {} : { profissional: professional }) };
  return { text: renderReminder(toSend.template, { ...values, extras }), parameters: null };
}

/** A consulta lida de novo, sem cache, ou `null` se ela ou a configuração mudou. */
async function freshAppointment({ tenantId, item, cfg, options }: Confirmation, phone: string): Promise<ClinicorpAgendaItem | null> {
  const latestConfig = (await loadAccountScheduleConfigs(tenantId)).get(tenantId);
  const day = dayKeyInZone(item.startsAt, cfg.timezone);
  const businessIds = options.businessIds ?? await tenantClinicorpBusinesses(tenantId);
  const agenda = await listClinicorpAgendas(tenantId, day, day, cfg.timezone, businessIds, { fresh: true });
  const fresh = agenda.status === "ok" ? agenda.items.find((a) => a.id === item.id) : null;
  if (!latestConfig || JSON.stringify(latestConfig) !== JSON.stringify(cfg) || !fresh || fresh.canceled) return null;
  if (fresh.startsAt.getTime() !== item.startsAt.getTime() || fresh.categoryId !== item.categoryId || fresh.category !== item.category) return null;
  if (cfg.clinicorpReminderRule?.enabled && fresh.professionalId !== item.professionalId) return null;
  return clinicorpWhatsappPhone(fresh.phone) === phone && !(await isPhoneBlocked(tenantId, phone)) ? fresh : null;
}

/** Confere tudo de novo com o envio já reservado. Nunca troca de provedor aqui. */
async function recheckConfirmation(confirmation: Confirmation, phone: string, toSend: ReminderRule, channel: Channel) {
  const { tenantId, item, cfg, now, options } = confirmation;
  if (!pickWhatsappChannel(await listWhatsappChannels(tenantId), channel.kind, channel.instanceId)) {
    return { reason: "channel", message: "O canal do paciente está desconectado." };
  }
  const fresh = await freshAppointment(confirmation, phone);
  if (!fresh) return { reason: "changed", message: "A configuração ou a consulta mudou. Confira os dados antes do envio." };
  // A etiqueta pode ter sido posta depois da varredura: confere a leitura de agora.
  const freshSkip = clinicorpConfirmationSkip(fresh);
  if (freshSkip) return { reason: "patient", message: freshSkip };
  if (await campaignBlocks(confirmation)) {
    return { reason: "campaign", message: "Os lembretes da campanha estão suspensos ou a regra não pôde ser conferida." };
  }
  if (options.operation) return null;
  const paused = await pauseBlockReason(tenantId, reminderDueAt(item.startsAt, toSend, cfg.timezone), now);
  return paused ? { reason: "paused", message: paused } : null;
}

type Prepared = { special: boolean; claim: ReminderClaim; closing: number[]; phone: string; channel: Channel; known: Contact; message: { text: string; parameters: string[] | null } };

async function sendClaimed(confirmation: Confirmation, prepared: Prepared): Promise<Result> {
  const { tenantId, item, now, history } = confirmation;
  const { claim, closing, phone, channel, known, message } = prepared;
  let messageId: string | null;
  try {
    messageId = channel.kind === "evolution" ? await channel.provider.sendMessage(channel.externalId, known?.phone ?? phone, message.text)
      : await channel.connection.provider.sendBroadcastTemplate(phone, channel.template, message.parameters!);
  } catch (error) {
    if (error instanceof QrSendBlocked) {
      await finishReminder(claim, "blocked", { provider: channel.kind, reason: error.message });
      return notSent("limit");
    }
    await finishReminder(claim, "unknown", { provider: channel.kind, reason: "O WhatsApp não confirmou o envio. Confira antes de tentar novamente." });
    return notSent("unknown");
  }
  if (!messageId) {
    await finishReminder(claim, "unknown", { provider: channel.kind, reason: "O WhatsApp respondeu sem identificar a mensagem. Confira o envio." });
    return notSent("unknown");
  }
  // O aceite é gravado antes das escritas opcionais de conversa e histórico.
  await finishReminder(claim, "sent", { provider: channel.kind, messageId, acceptedAt: now });
  try {
    await recordInConversation(confirmation, prepared, messageId);
  } catch { logProtectedFailure("[reminder] Envio aceito, mas histórico ainda não foi registrado."); }
  await markSent(tenantId, item, history, closing, now);
  return { sent: true, reason: "sent" };
}

async function recordInConversation({ tenantId, item, now }: Confirmation, { special, claim, phone, channel, known, message }: Prepared, messageId: string) {
  const created = known?.conversation ? null : await getOrCreateConversation(tenantId, phone, patientName(item) || undefined);
  const conversation = known?.conversation ?? created!.conversation;
  // Confirmação de clínico geral para quem nunca escreveu à clínica: paciente
  // da casa, não lead novo (`Lead.patientSince`). Quem já conversou segue lead.
  if (special && !conversation.lastInboundAt) {
    await prisma.lead.updateMany({ where: { tenantId, id: known?.id ?? created!.lead.id, patientSince: null }, data: { patientSince: now } });
  }
  await setConversationChannel(tenantId, conversation, channel.kind, { onlyIfUnset: true, instanceId: channel.instanceId });
  const saved = await prisma.message.create({ data: { conversationId: conversation.id, role: "assistant", content: message.text, whatsappMessageId: messageId } });
  await prisma.reminderDispatch.updateMany({ where: { id: claim.id, tenantId }, data: { conversationId: conversation.id } });
  await recordMessageContext(tenantId, saved?.id, "contact_reminder");
}

/**
 * Fecha os disparos indicados. `reminderSentAt` só quando uma mensagem saiu
 * (a `/agenda` mostra "lembrete enviado" a partir dele); numa consulta
 * remarcada, o envio da data antiga deixa de valer e é limpo.
 */
async function markSent(
  tenantId: string,
  item: ClinicorpAgendaItem,
  { already, moved }: History,
  closing: number[],
  sentAt: Date | null,
) {
  const remindersSent = [...new Set([...already, ...closing])];
  await prisma.clinicorpReminder.upsert({
    where: { tenantId_clinicorpAppointmentId: { tenantId, clinicorpAppointmentId: item.id } },
    create: { tenantId, clinicorpAppointmentId: item.id, startsAt: item.startsAt, remindersSent, reminderSentAt: sentAt },
    update: {
      startsAt: item.startsAt,
      remindersSent: { set: remindersSent },
      ...(sentAt ? { reminderSentAt: sentAt } : moved ? { reminderSentAt: null } : {}),
    },
  });
}
