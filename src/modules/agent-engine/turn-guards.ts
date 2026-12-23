import { prisma } from "@/lib/prisma";

/**
 * Espera que o contato termine de digitar antes de o agente responder.
 * Quem escreve "oi", "tudo bem?" e "queria um orçamento" em três mensagens
 * recebe UMA resposta, que enxerga as três.
 */
export const CONTACT_SETTLE_MS = 8_000;

/** Mensagem recebida há mais que isto não ganha resposta automática (fila parada, reentrega tardia). */
export const STALE_INCOMING_MS = 15 * 60_000;

export function isStaleIncoming(occurredAt: Date | undefined, now = Date.now()): boolean {
  return Boolean(occurredAt) && now - occurredAt!.getTime() > STALE_INCOMING_MS;
}

/** O contato escreveu de novo depois desta mensagem? Então quem responde é o turno da mais nova. */
export async function contactSpokeAgain(tenantId: string, conversationId: string, messageId: string): Promise<boolean> {
  const own = await prisma.message.findFirst({
    where: { id: messageId, conversationId, conversation: { tenantId } },
    select: { createdAt: true },
  });
  if (!own) return false;
  const newer = await prisma.message.findFirst({
    // Mensagens entregues em lote podem ter o mesmo instante: o desempate pelo id
    // garante que exatamente uma (a última) responda, em vez de todas ou nenhuma.
    where: {
      conversationId, conversation: { tenantId }, role: "user",
      OR: [{ createdAt: { gt: own.createdAt } }, { createdAt: own.createdAt, id: { gt: messageId } }],
    },
    select: { id: true },
  });
  return newer !== null;
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type SettleInput = { tenantId: string; conversationId: string; settleMs?: number };

/** Espera o contato terminar de digitar; `true` se ele escreveu de novo e a mais nova responde. */
export async function supersededAfterSettling(input: SettleInput, messageId: string | undefined): Promise<boolean> {
  if (!input.settleMs || !messageId) return false;
  await sleep(input.settleMs);
  return contactSpokeAgain(input.tenantId, input.conversationId, messageId);
}

/** Sem esperar: o contato escreveu de novo enquanto a resposta era gerada? */
export async function supersededNow(input: SettleInput, messageId: string | undefined): Promise<boolean> {
  if (!input.settleMs || !messageId) return false;
  return contactSpokeAgain(input.tenantId, input.conversationId, messageId);
}
