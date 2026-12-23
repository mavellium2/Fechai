import { prisma } from "@/lib/prisma";

/**
 * Números por QR code de uma unidade. A conta pode ter vários (uma linha por
 * `slot`); estas funções cuidam das linhas, e as Server Actions autorizam e
 * escolhem a unidade.
 */

const key = (tenantId: string, unitId: string, slot: number) => ({
  tenantId_provider_unitId_slot: { tenantId, provider: "evolution", unitId, slot },
});

/** Primeira posição livre da unidade (0, 1, 2…). */
export async function nextFreeQrSlot(tenantId: string, unitId: string): Promise<number> {
  const rows = await prisma.whatsappInstance.findMany({
    where: { tenantId, unitId, provider: "evolution" },
    select: { slot: true },
  });
  const taken = new Set(rows.map((r) => r.slot));
  let slot = 0;
  while (taken.has(slot)) slot += 1;
  return slot;
}

export type RemoveNumberResult = { ok: true } | { ok: false; error: string };

/**
 * Tira da lista um número que ainda não leu o código. Conectado não sai por aqui
 * e número que já teve conversas fica, porque elas apontam para ele. A instância
 * na Evolution não é apagada (levaria o histórico junto): o nome é fixo e o
 * próximo "Adicionar número" a reaproveita.
 */
export async function removePendingQrNumber(tenantId: string, unitId: string, slot: number): Promise<RemoveNumberResult> {
  const row = await prisma.whatsappInstance.findUnique({ where: key(tenantId, unitId, slot) });
  if (!row) return { ok: true };
  if (row.status === "connected") return { ok: false, error: "Este número está conectado. Use Desconectar." };
  const conversations = await prisma.conversation.count({ where: { tenantId, whatsappInstanceId: row.id } });
  if (conversations > 0) return { ok: false, error: "Este número já teve conversas e não pode ser removido." };
  await prisma.whatsappInstance.delete({ where: { id: row.id } });
  return { ok: true };
}

/** Nome do número; vazio apaga. Devolve quantas linhas mudaram. */
export async function setQrNumberLabel(tenantId: string, unitId: string, slot: number, label: string): Promise<number> {
  const { count } = await prisma.whatsappInstance.updateMany({
    where: { tenantId, unitId, provider: "evolution", slot },
    data: { label: label.trim().slice(0, 40) || null },
  });
  return count;
}

/** Regra de grupos do número (vazia = segue a da conta). Devolve quantas linhas mudaram. */
export async function setQrNumberIgnoreGroups(tenantId: string, unitId: string, slot: number, ignore: boolean): Promise<number> {
  const { count } = await prisma.whatsappInstance.updateMany({
    where: { tenantId, provider: "evolution", unitId, slot },
    data: { ignoreGroups: ignore },
  });
  return count;
}
