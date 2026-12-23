/**
 * O agente do primeiro agente (SDD assistente-de-agente, "Primeiro agente").
 *
 * O cadastro já cria o agente principal; esta função só o encontra. Conta sem
 * nenhum agente ganha um, desligado, pelo mesmo `createAgent` de /agentes e
 * com o mesmo limite de plano.
 */
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/modules/audit/log";
import { createAgent, getAgentUsage } from "@/modules/agents/manage";

export type FirstAgent = { id: string; name: string; enabled: boolean };

export type ResolvedFirstAgent = { ok: true; agent: FirstAgent; created: boolean } | { ok: false; error: string };

/** O agente principal não arquivado, ou o mais antigo. Escopo por conta. */
export function findFirstAgent(tenantId: string): Promise<FirstAgent | null> {
  return prisma.agent.findFirst({
    where: { tenantId, archived: false },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    select: { id: true, name: true, enabled: true },
  });
}

/** Desliga o agente (se estiver ligado) e registra, para ninguém responder contato real antes de "Ativar". */
export async function holdFirstAgentOff(tenantId: string, agent: FirstAgent): Promise<void> {
  if (!agent.enabled) return;
  await prisma.agent.update({ where: { id: agent.id, tenantId }, data: { enabled: false } });
  await recordAudit({
    event: "agent.updated",
    target: { type: "Agent", id: agent.id, label: agent.name },
    before: { enabled: true },
    after: { enabled: false },
    meta: { via: "primeiro-agente", motivo: "aguardando ativação" },
  });
}

/**
 * Devolve o agente a configurar. Com o primeiro agente ainda não ativado
 * (`active` falso), garante `enabled = false`.
 */
export async function resolveFirstAgent(tenantId: string, { active = false }: { active?: boolean } = {}): Promise<ResolvedFirstAgent> {
  const existing = await findFirstAgent(tenantId);
  if (existing) {
    if (!active) {
      await holdFirstAgentOff(tenantId, existing);
      return { ok: true, agent: { ...existing, enabled: false }, created: false };
    }
    return { ok: true, agent: existing, created: false };
  }

  const usage = await getAgentUsage(tenantId);
  if (!usage.canCreate) return { ok: false, error: `Seu plano permite ${usage.limit} agente(s). Exclua um ou mude de plano.` };

  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } });
  const name = (tenant?.name ?? "").trim().slice(0, 60) || "Meu agente";
  const created = await createAgent(tenantId, name);
  // `createAgent` não escolhe o estado: o primeiro agente nasce desligado.
  await prisma.agent.update({ where: { id: created.id, tenantId }, data: { enabled: false } });
  await recordAudit({
    event: "agent.created",
    target: { type: "Agent", id: created.id, label: created.name },
    after: { name: created.name },
    meta: { via: "primeiro-agente" },
  });
  return { ok: true, agent: { id: created.id, name: created.name, enabled: false }, created: true };
}
