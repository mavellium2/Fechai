import { prisma } from "@/lib/prisma";
import { ACTION_BY_KEY, type ActionKey } from "./actions";

/**
 * Registra métricas reais de uso de documentos (RAG) e ferramentas durante um
 * turno de atendimento real. Nunca lança e nunca bloqueia a resposta.
 */
export async function recordTurnIntelligenceUsage(input: {
  tenantId: string;
  agentId: string;
  isTest: boolean;
  dryRun?: boolean;
  retrievedDocumentIds: string[];
  toolsUsed: string[];
}): Promise<void> {
  if (input.isTest || input.dryRun) return;

  const now = new Date();
  const docIds = [...new Set(input.retrievedDocumentIds.filter(Boolean))];
  const actionKeys = [...new Set(input.toolsUsed.filter((key) => key in ACTION_BY_KEY))] as ActionKey[];

  const writes: Promise<unknown>[] = [];

  if (docIds.length > 0 && typeof prisma.knowledgeDocument?.updateMany === "function") {
    writes.push(
      prisma.knowledgeDocument
        .updateMany({
          where: { tenantId: input.tenantId, agentId: input.agentId, id: { in: docIds } },
          data: { retrievalCount: { increment: 1 }, lastRetrievedAt: now },
        })
        .catch(() => null),
    );
  }

  if (actionKeys.length > 0 && typeof prisma.tenantAction?.updateMany === "function") {
    writes.push(
      prisma.tenantAction
        .updateMany({
          where: { tenantId: input.tenantId, agentId: input.agentId, key: { in: actionKeys } },
          data: { usageCount: { increment: 1 }, lastUsedAt: now },
        })
        .catch(() => null),
    );
  }

  if (writes.length > 0) await Promise.all(writes);
}
