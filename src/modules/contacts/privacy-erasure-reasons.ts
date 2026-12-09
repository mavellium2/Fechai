export const CONTACT_ERASURE_REASON_LABELS = {
  TITULAR: "Pedido do titular",
  REPRESENTANTE: "Pedido do representante",
  OUTRO: "Outro motivo",
} as const;

export type ContactErasureReason = keyof typeof CONTACT_ERASURE_REASON_LABELS;

export const CONTACT_ERASURE_STATUS_LABELS = {
  PENDING: "Aguardando revisão",
  APPROVED: "Aprovação registrada",
  CHANGES_REQUESTED: "Devolvida para revisão",
} as const;

export const CONTACT_ERASURE_RETURN_REASON_LABELS = {
  IDENTITY_PENDING: "Identidade ou representação pendente",
  SCOPE_PENDING: "Dados e vínculos ainda em conferência",
  RETENTION_PENDING: "Guarda ou exceções ainda em análise",
  REVOKED: "Aprovação retirada pela clínica",
} as const;

export type ContactErasureReturnReason = keyof typeof CONTACT_ERASURE_RETURN_REASON_LABELS;
