import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { evaluateDocumentCloneEligibility } from "./clone-policy";

export type DocumentGovernanceResult =
  | { ok: true; documentId: string; tenantId: string; title: string; reusable: boolean }
  | { ok: false; error: string };

/**
 * Classifica um documento da base como reutilizável ou exclusivo da empresa.
 * Barreira no backend: impede promover documentos derivados de atendimento real
 * (KnowledgeGap) ou arquivos enviados pela clínica.
 */
export async function setDocumentReusability(input: {
  agentId: string;
  documentId: string;
  reusable: boolean;
}): Promise<DocumentGovernanceResult> {
  return systemScope("admin: classificação de reutilização de documento", async () => {
    const doc = await prisma.knowledgeDocument.findFirst({
      where: { id: input.documentId, agentId: input.agentId },
      select: { id: true, tenantId: true, title: true, sourceKind: true, fileUrl: true, reusable: true },
    });
    if (!doc) return { ok: false, error: "Documento não encontrado neste agente." };

    if (input.reusable) {
      const linkedGap = await prisma.knowledgeGap.findFirst({
        where: { tenantId: doc.tenantId, documentId: doc.id },
        select: { id: true },
      });
      const gapIds = new Set(linkedGap ? [doc.id] : []);
      const check = evaluateDocumentCloneEligibility({ ...doc, reusable: true }, gapIds);
      if (!check.eligible) {
        return { ok: false, error: `Não é permitido marcar como reutilizável: ${check.reason}` };
      }
    }

    await prisma.knowledgeDocument.updateMany({
      where: { id: doc.id, tenantId: doc.tenantId, agentId: input.agentId },
      data: { reusable: input.reusable },
    });

    return { ok: true, documentId: doc.id, tenantId: doc.tenantId, title: doc.title, reusable: input.reusable };
  });
}
