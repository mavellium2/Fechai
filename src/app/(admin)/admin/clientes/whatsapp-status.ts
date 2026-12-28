export const WHATSAPP_PT: Record<string, string> = {
  connected: "conectado",
  pending_qr: "aguardando QR",
  disconnected: "desconectado",
};

/** Ponto de status do WhatsApp: cor + texto, nunca só cor (design-ui, §4). */
export const WHATSAPP_DOT: Record<string, string> = {
  connected: "bg-success",
  pending_qr: "bg-warn",
  disconnected: "bg-line-strong",
};
