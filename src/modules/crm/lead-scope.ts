import type { Prisma } from "@prisma/client";
import { DEFAULT_PIPELINE_KEY } from "./pipeline";

export const activeCrm = { status: "active", crmEnabled: true };

export function realBoardLeads(tenantId: string): Prisma.LeadWhereInput {
  return {
    tenantId, tenant: activeCrm, isTest: false,
    stage: { tenantId, archivedAt: null, pipeline: { key: DEFAULT_PIPELINE_KEY } },
    OR: [{ conversation: null }, { conversation: { is: { tenantId, isTest: false } } }],
  };
}

/**
 * Quem pode ser aberto e atendido pelo CRM: o quadro atual e, com os funis
 * ligados, quem tem oportunidade (o importado não tem etapa). Migração, quadro
 * anterior e exclusão seguem em `realBoardLeads`.
 */
export function workspaceLeads(tenantId: string): Prisma.LeadWhereInput {
  const { stage, ...real } = realBoardLeads(tenantId);
  return {
    ...real,
    AND: [{ OR: [{ stage }, { tenant: { funnelBoardEnabledAt: { not: null } }, opportunities: { some: { tenantId } } }] }],
  };
}
