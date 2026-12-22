import { logProtectedFailure } from "../../src/lib/protected-log";
import { getBroadcastConnection } from "../../src/modules/broadcasts/connection";
import { renderBroadcast } from "../../src/modules/whatsapp/template";
import { metaReminderParameters, outsideMetaWindow } from "../../src/modules/scheduling/meta-reminder";
import { dateInZone, timeInZone } from "../../src/lib/time";
import { findWhatsappChannel } from "../../src/modules/whatsapp/instances";
import { getWhatsAppProviderForInstance } from "../../src/modules/whatsapp/meta-config";
import { QrSendBlocked } from "../../src/modules/whatsapp/qr-limit";
import type { PreparedReminder } from "./reminder-recheck";

type Instance = NonNullable<Awaited<ReturnType<typeof findWhatsappChannel>>>;

export type Delivery =
  /** O WhatsApp aceitou. Sem `messageId` não dá para acompanhar: vira resultado incerto. */
  | { kind: "accepted"; provider: string; messageId: string | null; text: string }
  /** Pode ter saído. Nunca tente de novo sozinho. */
  | { kind: "unconfirmed"; provider: string }
  | { kind: "not_sent"; reason: string; provider?: string };

const CHANNEL_UNAVAILABLE = "O canal do paciente está desconectado ou não foi configurado.";

/**
 * Fora das 24h a Meta só aceita template aprovado; texto livre seria
 * recusado. Sem template (ou com dado faltando) não envia.
 */
async function sendMetaTemplate({ appt, phone, cfg, toSend, special }: PreparedReminder, instance: Instance, externalId: string): Promise<Delivery> {
  const selected = toSend === special?.reminder ? special : null;
  const template = selected ? selected.metaTemplate : cfg.metaReminderTemplate;
  if (!template) return { kind: "not_sent", reason: "Fora da janela de 24h da Meta: escolha um template aprovado em Lembretes." };
  const parameters = metaReminderParameters(template, {
    nome: appt.lead?.name?.trim() ?? "",
    data: dateInZone(appt.startsAt, cfg.timezone),
    hora: timeInZone(appt.startsAt, cfg.timezone),
    local: cfg.location,
    profissional: selected?.professional,
  });
  const connection = parameters ? await getBroadcastConnection(appt.tenantId, instance.metaPhoneNumberId ?? externalId) : null;
  if (!parameters || !connection) {
    return { kind: "not_sent", reason: "Fora da janela de 24h da Meta: o template precisa do nome do contato e do local preenchidos." };
  }
  const messageId = await connection.provider.sendBroadcastTemplate(phone, template, parameters);
  return { kind: "accepted", provider: instance.provider, messageId, text: renderBroadcast(template, parameters) };
}

/** Envia pelo número em que o paciente escreveu. */
export async function deliverReminder(prepared: PreparedReminder, text: string): Promise<Delivery> {
  const { appt, phone, now } = prepared;
  // Com as duas conexões, a dele fora do ar espera (o disparo não é
  // consumido), não troca de número.
  const instance = await findWhatsappChannel(
    appt.tenantId,
    appt.conversation?.whatsappProvider ?? appt.lead?.conversation?.whatsappProvider,
    appt.conversation?.whatsappInstanceId ?? appt.lead?.conversation?.whatsappInstanceId,
  );
  if (!instance?.externalId) return { kind: "not_sent", reason: CHANNEL_UNAVAILABLE };
  try {
    const provider = getWhatsAppProviderForInstance(instance);
    if (!provider.isConfigured()) return { kind: "not_sent", reason: CHANNEL_UNAVAILABLE };
    const lastInboundAt = appt.conversation?.lastInboundAt ?? appt.lead?.conversation?.lastInboundAt;
    if (instance.provider === "meta" && outsideMetaWindow(lastInboundAt, now)) {
      return await sendMetaTemplate(prepared, instance, instance.externalId);
    }
    const messageId = await provider.sendMessage(instance.externalId, phone, text);
    return { kind: "accepted", provider: instance.provider, messageId, text };
  } catch (error) {
    // O limite do QR recusa antes de qualquer envio: nada saiu.
    if (error instanceof QrSendBlocked) return { kind: "not_sent", provider: instance.provider, reason: error.message };
    logProtectedFailure("[lembrete] envio não confirmado");
    return { kind: "unconfirmed", provider: instance.provider };
  }
}
