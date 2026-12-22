import { z } from "zod";

export const RETENTION_THRESHOLD_FIELDS = ["conversationDays", "audioDays", "auditDays"] as const;
export const RETENTION_MIN_DAYS = 1;
export const RETENTION_MAX_DAYS = 36_500;

// Limite técnico da simulação. Os prazos de retenção ainda dependem da SEG-18.
const threshold = z.number().int().min(RETENTION_MIN_DAYS).max(RETENTION_MAX_DAYS).nullable();
export const retentionThresholdsSchema = z.object({
  conversationDays: threshold,
  audioDays: threshold,
  auditDays: threshold,
});

export type RetentionThresholds = z.infer<typeof retentionThresholdsSchema>;

export const RETENTION_PREVIEW_LABELS = {
  conversations: "Conversas inativas",
  audioReferences: "Referências de áudio",
  auditEvents: "Eventos de auditoria",
  approvedReportVersions: "Versões de relatórios mensais fechadas na conta",
} as const;

export const RETENTION_PURGE_LABELS = {
  conversations: "Conversas com conteúdo removido",
  messages: "Mensagens com conteúdo removido",
  insights: "Análises de conversa tratadas",
  comments: "Comentários removidos",
  audioObjects: "Arquivos de áudio removidos",
  audioReferences: "Referências de áudio removidas",
  audioHeld: "Áudios compartilhados ou em revisão",
  audioFailures: "Áudios pendentes de nova tentativa",
} as const;
