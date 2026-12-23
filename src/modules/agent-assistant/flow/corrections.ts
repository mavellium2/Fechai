/**
 * Correções do teste rápido ("Corrigir"). O contrato da ficha (`AgentBrief`) não
 * tem campo de correções, então a regra confirmada fica no histórico do
 * assistente, como a mensagem "Regra anotada: ...". A construtora do prompt lê
 * com `listCorrections` (por conta e agente) e usa na camada 6 (exemplo) ou na 7 (regra).
 */
import { prisma } from "@/lib/prisma";
import type { Actor } from "../types";
import type { ChatEntry, HistoryStore } from "../chat/history";

export const CORRECTION_MARKER = "Regra anotada: ";
const MAX_RULE = 400;
const MAX_LIST = 20;

export const correctionText = (rule: string) => `${CORRECTION_MARKER}${rule.replace(/\s+/g, " ").trim().slice(0, MAX_RULE)}`;

export function saveCorrection(history: HistoryStore, actor: Actor, rule: string): Promise<ChatEntry> {
  return history.save(actor, "assistant", correctionText(rule));
}

/** Regras confirmadas pelo dono para este agente, da mais antiga para a mais nova. */
export async function listCorrections(tenantId: string, agentId: string): Promise<string[]> {
  const rows = await prisma.assistantMessage.findMany({
    where: { tenantId, agentId, role: "assistant", content: { startsWith: CORRECTION_MARKER } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: MAX_LIST,
    select: { content: true },
  });
  return rows.reverse().map((r) => r.content.slice(CORRECTION_MARKER.length));
}
