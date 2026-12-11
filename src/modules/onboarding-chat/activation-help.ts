// Ajuda humana da conexão. Sem imports de servidor: a tela também usa.

/** O mesmo WhatsApp comercial do rodapé do site. */
const SUPPORT_WHATSAPP = "5514991779502";

export const HELP_URL = `https://wa.me/${SUPPORT_WHATSAPP}?text=${encodeURIComponent(
  "Olá! Quero ajuda da Mavellium para conectar o WhatsApp no Fechai. Podemos agendar 15 minutos?",
)}`;
