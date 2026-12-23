// Entradas do Fluxo B (criar agente). Funções puras: telas e actions usam o mesmo arquivo, sem banco.
import type { FlowEntry, FlowInput } from "@/modules/agent-brief/types";

/** Nome provisório de um agente novo; o dono escolhe o nome na pergunta B10. */
export const NEW_AGENT_NAME = "Novo agente";

const ENTRIES: readonly FlowEntry[] = ["primeiro", "novo", "copia"];

/** Valor de `?entrada=` da URL, ou `null` se não for um dos três. */
export function parseEntry(value: unknown): FlowEntry | null {
  return typeof value === "string" && (ENTRIES as readonly string[]).includes(value) ? (value as FlowEntry) : null;
}

/**
 * "Primeiro" quando a conta ainda não tem agente ativado nem outro rascunho
 * (o agente que acabou de ser criado não entra na conta). Caso contrário, "novo".
 */
export function pickEntry(existing: { activated: number; drafts: number }): Extract<FlowEntry, "primeiro" | "novo"> {
  return existing.activated === 0 && existing.drafts === 0 ? "primeiro" : "novo";
}

/** O que o chat do assistente recebe para abrir o fluxo. A cópia sem origem vira "novo". */
export function flowFor(entry: FlowEntry, copyFromAgentId?: string | null): FlowInput {
  if (entry === "copia" && copyFromAgentId) return { mode: "agent_flow", entry, copyFromAgentId };
  return { mode: "agent_flow", entry: entry === "copia" ? "novo" : entry };
}

/** Endereço da tela de criação. */
export function createPath(agentId: string, entry: FlowEntry, copyFromAgentId?: string | null): string {
  const query = new URLSearchParams({ entrada: entry });
  if (entry === "copia" && copyFromAgentId) query.set("de", copyFromAgentId);
  return `/agentes/${agentId}/criar?${query.toString()}`;
}

/** Endereço de "Como este agente pensa". */
export const thinkPath = (agentId: string) => `/agentes/${agentId}/pensa`;

/** "Continuar" um rascunho: a tela decide a entrada pelo que a conta já tem. */
export const continuePath = (agentId: string) => `/agentes/${agentId}/criar`;
