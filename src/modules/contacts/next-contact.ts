/** Próximo contato: a tarefa pendente de um contato. Usado no servidor e na tela. */
export const CONTACT_CHANNELS = [
  { value: "whatsapp", label: "WhatsApp" },
  { value: "call", label: "Ligação" },
  { value: "other", label: "Outro" },
] as const;

export type ContactChannel = (typeof CONTACT_CHANNELS)[number]["value"];

export const channelLabel = (channel: ContactChannel) => CONTACT_CHANNELS.find(({ value }) => value === channel)!.label;
export const isContactChannel = (value: unknown): value is ContactChannel => CONTACT_CHANNELS.some((item) => item.value === value);
