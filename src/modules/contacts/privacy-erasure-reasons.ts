export const CONTACT_ERASURE_REASON_LABELS = {
  TITULAR: "Pedido do titular",
  REPRESENTANTE: "Pedido do representante",
  OUTRO: "Outro motivo",
} as const;

export type ContactErasureReason = keyof typeof CONTACT_ERASURE_REASON_LABELS;
