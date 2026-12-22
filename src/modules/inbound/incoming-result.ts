import type { getOrCreateConversation } from "@/modules/crm/conversation";
import type { IncomingMessage, WhatsAppProvider } from "@/modules/whatsapp/provider";

export type IncomingWebhookResult = {
  body: Record<string, unknown>;
  status?: number;
};
export const ok = (body: Record<string, unknown>): IncomingWebhookResult => ({ body });

/** A conversa como `getOrCreateConversation` devolve. */
export type IncomingConversation = Awaited<ReturnType<typeof getOrCreateConversation>>["conversation"];

/** Mensagem que passou por todas as portas (`incoming-gate.ts`) e já tem conta. */
export type AcceptedMessage = {
  incoming: IncomingMessage;
  provider: WhatsAppProvider;
  tenantId: string;
  instance: { id: string; unitId: string | null; agentReplies: boolean };
  trackChannel: (conversation: { id: string; whatsappProvider?: string | null; whatsappInstanceId?: string | null }) => Promise<void>;
};
