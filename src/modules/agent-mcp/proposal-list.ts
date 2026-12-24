import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { effectiveStatus, type ProposalStatus } from "./proposals";

export type ProposalAdminRow = {
  id: string; tenantId: string; tenantName: string; agentName: string; reason: string;
  status: ProposalStatus; createdAt: Date; expiresAt: Date; decidedAt: Date | null;
};

const DECIDED_SHOWN = 50;

/**
 * Propostas de todas as contas, para a tela do superadmin: as que esperam
 * decisão, da que vence antes para a que vence depois, e as últimas já
 * encerradas. As chamadas MCP nunca passam por aqui. Quem chama garante o superadmin.
 */
export async function listAllProposals(now: Date = new Date()): Promise<ProposalAdminRow[]> {
  const select = {
    id: true, tenantId: true, reason: true, status: true, createdAt: true, expiresAt: true, decidedAt: true,
    tenant: { select: { name: true } }, agent: { select: { name: true } },
  } as const;
  const waiting = { status: "pending", expiresAt: { gt: now } };
  const [pending, closed] = await systemScope("admin: propostas MCP de todas as contas", () => Promise.all([
    prisma.agentChangeProposal.findMany({ where: waiting, orderBy: { expiresAt: "asc" }, select }),
    prisma.agentChangeProposal.findMany({ where: { NOT: waiting }, orderBy: { createdAt: "desc" }, take: DECIDED_SHOWN, select }),
  ]));
  return [...pending, ...closed].map(({ tenant, agent, ...row }) => ({ ...row, status: effectiveStatus(row, now), tenantName: tenant.name, agentName: agent.name }));
}
