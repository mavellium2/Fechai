/**
 * Ativar qualquer agente (Fluxo B, "Ativação"). As proteções são as do
 * primeiro agente: só liga com número que o provedor confirma conectado,
 * clique repetido não religa nada, e a ligação fica na auditoria. O que é só
 * do primeiro agente: avançar a sessão de cadastro para "ativo" e avisar a
 * Mavellium.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/modules/audit/log";
import { rebuildIfNeeded } from "@/modules/agent-builder";
import { agentBriefService } from "@/modules/agent-brief/service";
import { alertMavellium, confirmedByProvider, replyingChannels } from "./channels";
import { blockersMessage } from "./gate";

export type ActivateResult = { ok: true; already: boolean; first: boolean } | { ok: false; error: string; code: 404 | 409 };

const fail = (error: string, code: 404 | 409 = 409): ActivateResult => ({ ok: false, error, code });

/** Etapas da sessão em que o primeiro agente ainda não foi ativado. */
const PENDING_SESSION = ["testando", "conectando", "conectado"] as const;

/** A ficha ganha `completedAt`: a partir daqui o agente desligado não volta à lista de rascunhos. */
function completedBrief(brief: unknown, at: Date): Prisma.InputJsonValue | undefined {
  if (!brief || typeof brief !== "object" || Array.isArray(brief)) return undefined;
  return { ...(brief as Record<string, unknown>), completedAt: at.toISOString() } as Prisma.InputJsonValue;
}

export async function activateAgentById(tenantId: string, agentId: string): Promise<ActivateResult> {
  const [tenant, agent] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true, status: true, metaWhatsappEnabled: true } }),
    prisma.agent.findFirst({ where: { id: agentId, tenantId, archived: false }, select: { id: true, name: true, enabled: true, brief: true } }),
  ]);
  if (!tenant || !agent) return fail("Agente não encontrado.", 404);
  if (tenant.status === "suspended") return fail("Sua conta está suspensa. Fale com o suporte.");
  // Clique repetido não religa um agente que alguém desligou depois.
  if (agent.enabled) return { ok: true, already: true, first: false };

  const blockers = await agentBriefService.activationBlockers(tenantId, agentId);
  if (blockers.length) return fail(blockersMessage(blockers));

  // As instruções vão ao ar atualizadas: se algo mudou depois da última montagem, remonta antes. Nunca lança.
  await rebuildIfNeeded(tenantId, agentId);

  const ready = await replyingChannels(tenantId, tenant.metaWhatsappEnabled);
  if (!(await confirmedByProvider(ready))) {
    return fail("Não conseguimos confirmar um número conectado. Conecte o WhatsApp de novo ou tente em instantes.");
  }

  const first = (await prisma.agent.count({ where: { tenantId, archived: false, enabled: true } })) === 0;
  const now = new Date();
  const brief = completedBrief(agent.brief, now);
  await prisma.$transaction([
    prisma.agent.update({ where: { id: agent.id, tenantId }, data: { enabled: true, ...(brief ? { brief } : {}) } }),
    ...(first
      ? [
          prisma.onboardingSession.updateMany({ where: { tenantId, status: { in: [...PENDING_SESSION] } }, data: { status: "ativo", completedAt: now } }),
          prisma.tenant.update({ where: { id: tenantId }, data: { onboardingCompleted: true } }),
        ]
      : []),
  ]);
  await recordAudit({
    event: "agent.updated",
    target: { type: "Agent", id: agent.id, label: agent.name },
    before: { enabled: false },
    after: { enabled: true },
    meta: { via: "criar-agente", motivo: "ativação", primeiro: first },
  });
  if (first) await alertMavellium(tenantId, tenant.name, "agente ativado");
  return { ok: true, already: false, first };
}

/**
 * "Conectar depois": o agente fica como rascunho (desligado, com a ficha
 * aberta) e o painel é liberado. No primeiro agente, a sessão de cadastro
 * também sai da fila do redirecionamento.
 */
export async function keepAsDraft(tenantId: string, agentId: string): Promise<ActivateResult> {
  const agent = await prisma.agent.findFirst({ where: { id: agentId, tenantId, archived: false }, select: { id: true, name: true, enabled: true } });
  if (!agent) return fail("Agente não encontrado.", 404);
  if (agent.enabled) return { ok: true, already: true, first: false };
  // Só a sessão ainda pendente é adiada: uma ativação em outra aba não é desfeita.
  await prisma.onboardingSession.updateMany({
    where: { tenantId, status: { in: [...PENDING_SESSION] }, completedAt: null },
    data: { completedAt: new Date() },
  });
  return { ok: true, already: false, first: false };
}
