/**
 * Identidade do contato do Instagram. Sem banco, para qualquer tela ou worker
 * decidir "isto não é um número de WhatsApp" sem puxar o Prisma.
 *
 * O contato do Direct não tem telefone. Segue o padrão do widget (`web:`): o
 * `Lead.phone` guarda `ig:<IGSID>`, onde IGSID é o id da pessoa naquela conta
 * profissional (o `sender.id` do webhook). Esse valor NUNCA pode ser tratado
 * como telefone: nenhum envio de WhatsApp, lembrete, follow-up por número,
 * Disparo ou mascaramento de telefone pode usá-lo.
 */
export const INSTAGRAM_PHONE_PREFIX = "ig:";

const IGSID = /^\d{5,30}$/;

export function instagramPhone(igsid: string): string {
  if (!IGSID.test(igsid)) throw new Error("IGSID inválido.");
  return `${INSTAGRAM_PHONE_PREFIX}${igsid}`;
}

export function isInstagramPhone(phone: string | null | undefined): boolean {
  return typeof phone === "string" && phone.startsWith(INSTAGRAM_PHONE_PREFIX) && IGSID.test(phone.slice(INSTAGRAM_PHONE_PREFIX.length));
}

/** Há por onde falar com o contato: WhatsApp conectado ou, no Instagram, o próprio Direct. */
export function hasMessagingChannel(whatsappConnected: boolean, phone: string | null | undefined): boolean {
  return whatsappConnected || isInstagramPhone(phone);
}

/** O IGSID de um `ig:<id>`; `null` para qualquer outro valor. */
export function igsidOf(phone: string | null | undefined): string | null {
  return isInstagramPhone(phone) ? phone!.slice(INSTAGRAM_PHONE_PREFIX.length) : null;
}

/** Janela de resposta do Instagram: 24 h depois da última mensagem do contato. */
export const INSTAGRAM_REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

export function withinInstagramWindow(lastInboundAt: Date | null | undefined, now = new Date()): boolean {
  return Boolean(lastInboundAt) && now.getTime() - lastInboundAt!.getTime() < INSTAGRAM_REPLY_WINDOW_MS;
}
