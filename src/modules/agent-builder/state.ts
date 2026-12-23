import type { Prisma } from "@prisma/client";

/**
 * Estado do prompt construído. Arquivo folha (só tipos do Prisma), para o motor
 * (`persona-apply`) consultar sem puxar o pipeline e sem ciclo entre módulos.
 */
type Db = Pick<Prisma.TransactionClient, "agentPromptVersion">;

export type ReviewRecord = {
  needsRebuild?: boolean;
  [key: string]: unknown;
};

/**
 * O agente foi construído (tem versão de prompt)? Então a gravação de persona NÃO
 * recompõe o `systemPrompt` pelo texto antigo: isso apagaria a construção.
 * Marca `needsRebuild` na versão vigente; quem grava chama `rebuildIfNeeded` depois.
 * Nunca lança: qualquer falha devolve `false` e o comportamento antigo segue valendo.
 */
export async function markNeedsRebuild(db: unknown, tenantId: string, agentId: string): Promise<boolean> {
  try {
    const table = (db as Partial<Db>).agentPromptVersion;
    if (!table) return false;
    const latest = await table.findFirst({ where: { tenantId, agentId }, orderBy: { version: "desc" }, select: { id: true, review: true } });
    if (!latest) return false;
    const review = (latest.review && typeof latest.review === "object" && !Array.isArray(latest.review) ? latest.review : {}) as ReviewRecord;
    await table.updateMany({ where: { id: latest.id, tenantId }, data: { review: { ...review, needsRebuild: true } as Prisma.InputJsonValue } });
    return true;
  } catch {
    return false;
  }
}
