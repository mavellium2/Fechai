import { prisma } from "@/lib/prisma";
import { normalizeBrief } from "./context";
import { emptyBrief } from "./rules";
import type { AgentBrief } from "./types";

/** Campos que a cópia leva: função, tarefas, limites (B4 a B9) e tom. */
const COPIED = ["role", "roleText", "tasks", "schedulingMode", "pricePolicy", "ask", "handoff", "agentHours", "knowledge", "tone"] as const;

/**
 * Parte do agente de origem para criar outro. Nome, público e número ficam vazios:
 * são sempre perguntados. As duas pontas precisam ser da conta.
 */
export async function copyBriefFrom(
  tenantId: string,
  sourceAgentId: string,
  targetAgentId: string,
): Promise<{ ok: true; brief: AgentBrief } | { ok: false; error: string }> {
  const [source, target] = await Promise.all([
    prisma.agent.findFirst({ where: { id: sourceAgentId, tenantId }, select: { brief: true } }),
    prisma.agent.findFirst({ where: { id: targetAgentId, tenantId }, select: { id: true } }),
  ]);
  if (!source || !target) return { ok: false, error: "Agente não encontrado nesta conta." };

  const now = new Date().toISOString();
  const from = normalizeBrief(source.brief, now);
  const brief: Record<string, unknown> = { ...emptyBrief(now) };
  for (const key of COPIED) if (from[key] !== undefined) brief[key] = from[key];
  const saved = await prisma.agent.updateMany({ where: { id: targetAgentId, tenantId }, data: { brief: brief as object } });
  if (saved.count !== 1) return { ok: false, error: "Agente não encontrado nesta conta." };
  return { ok: true, brief: brief as AgentBrief };
}
