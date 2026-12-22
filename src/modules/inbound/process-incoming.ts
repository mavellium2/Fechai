import { SuppressedContactError } from "@/modules/whatsapp/contact-suppression";
import { handleContactMessage } from "./incoming-contact-message";
import { passIncomingGate } from "./incoming-gate";
import { ok, type IncomingWebhookResult } from "./incoming-result";
import { handleTeamMessage } from "./incoming-team-message";
import type { IncomingMessage, WhatsAppProvider } from "@/modules/whatsapp/provider";

export type { IncomingWebhookResult } from "./incoming-result";

/** Fluxo comum depois que cada provedor autenticou e converteu seu webhook. */
export async function processIncomingWhatsapp(
  incoming: IncomingMessage,
  provider: WhatsAppProvider,
): Promise<IncomingWebhookResult> {
  try {
    const gate = await passIncomingGate(incoming, provider);
    if (gate.kind === "stop") return gate.result;
    return await (incoming.isFromMe ? handleTeamMessage(gate.message) : handleContactMessage(gate.message));
  } catch (error) {
    if (error instanceof SuppressedContactError) return ok({ ignored: "número bloqueado" });
    throw error;
  }
}
