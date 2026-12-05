/**
 * Quem está cuidando da conversa agora. Calculado dos campos que o transbordo
 * já usa, para não existir uma segunda verdade; só o encerramento tem coluna
 * própria (`Conversation.closedAt`).
 */
export type ServiceSituation = "ai" | "waiting" | "human" | "closed";

export type SituationFields = {
  needsHuman: boolean;
  agentPaused: boolean;
  assignedUserId: string | null;
  closedAt: Date | null;
};

/** Sinal de equipe vale mais que um encerramento antigo. */
export function serviceSituation({ needsHuman, agentPaused, assignedUserId, closedAt }: SituationFields): ServiceSituation {
  if (assignedUserId) return "human";
  if (needsHuman) return "waiting";
  if (agentPaused) return "human";
  return closedAt ? "closed" : "ai";
}

export const SERVICE_COLUMNS: { key: ServiceSituation; title: string; empty: string }[] = [
  { key: "ai", title: "IA", empty: "Nenhum contato conversou com a IA nas últimas 24 horas." },
  { key: "waiting", title: "Aguardando humano", empty: "Ninguém esperando a equipe." },
  { key: "human", title: "Em atendimento humano", empty: "Nenhum atendimento com a equipe." },
  { key: "closed", title: "Encerrado hoje", empty: "Nada encerrado hoje." },
];
