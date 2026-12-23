/**
 * Número de WhatsApp por onde o agente responderia, e o aviso interno da
 * ativação. Vivem aqui, e não em `onboarding-chat`, porque a ativação de
 * qualquer agente (`activate.ts`) usa as mesmas conferências do primeiro.
 */
import { sendMail } from "@/lib/mail";
import { agentRepliesOn, channelProvider, isReadyChannel, listWhatsappChannels, type WhatsappChannel } from "@/modules/whatsapp/instances";
import { getWhatsAppProviderForInstance } from "@/modules/whatsapp/meta-config";

/** Linhas do banco por onde o agente responderia. */
export async function replyingChannels(tenantId: string, metaEnabled: boolean): Promise<WhatsappChannel[]> {
  const channels = await listWhatsappChannels(tenantId);
  return channels.filter((c) => isReadyChannel(c) && agentRepliesOn(c) && (metaEnabled || channelProvider(c) !== "meta"));
}

/** O status do banco é lembrança: antes de ativar, pergunta ao provedor. */
export async function confirmedByProvider(channels: WhatsappChannel[]): Promise<boolean> {
  for (const channel of channels) {
    const provider = getWhatsAppProviderForInstance(channel);
    if (!provider.isConfigured() || !provider.getConnectionState) continue;
    const live = await provider.getConnectionState(channel.externalId!).catch(() => null);
    if (live?.reachable && live.exists && live.status === "connected") return true;
  }
  return false;
}

/** Aviso interno. Nunca derruba a ação do cliente. */
export async function alertMavellium(tenantId: string, tenantName: string, what: string) {
  const to = process.env.ONBOARDING_ALERT_EMAIL || process.env.KNOWLEDGE_GAPS_ADMIN_EMAIL;
  if (!to) return console.warn(`[onboarding] sem e-mail de alerta configurado: ${what} (${tenantId})`);
  const subject = `Onboarding: ${what}`;
  const text = `${tenantName} (conta ${tenantId}): ${what}.`;
  const html = `<p>${text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!)}</p>`;
  const sent = await sendMail({ to, subject, text, html }).catch(() => ({ ok: false }));
  if (!sent.ok) console.error(`[onboarding] alerta não enviado: ${what} (${tenantId})`);
}

/** Rótulo curto de um número, para o botão "usar o número já conectado". Sem expor o identificador do provedor. */
export function channelLabel(channel: WhatsappChannel): string {
  return channelProvider(channel) === "meta" ? "WhatsApp oficial" : "WhatsApp por código QR";
}
