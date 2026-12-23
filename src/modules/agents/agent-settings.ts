import { prisma } from "@/lib/prisma";
import { planOf } from "@/modules/billing/plans";
import { ACTION_BY_KEY, type ActionKey } from "@/modules/agent-engine/actions";
import { isFishAudioConfigured } from "@/modules/voice/fish";
import { recordChange } from "@/modules/audit/log";

/**
 * Núcleo de ligar/desligar do agente: o agente inteiro, os comportamentos de
 * áudio e as ações. Compartilhado pelas Server Actions de `/agentes` e pelo
 * assistente de configuração (`modules/agent-assistant`), para a regra e a
 * auditoria serem UMAS. Quem chama já autorizou e já confirmou que o agente é
 * da conta (`getAgentOwned`); aqui o `tenantId` entra em toda consulta e gravação.
 */

export type CoreResult = { ok: boolean; error?: string };

type AgentRef = { id: string; name: string };

/** Ligar/desligar o agente: desligado, ele para de responder aos clientes. */
export async function setAgentEnabledCore(
  tenantId: string,
  agent: AgentRef & { enabled: boolean },
  enabled: boolean,
  meta?: Record<string, unknown>,
): Promise<CoreResult> {
  await prisma.agent.update({ where: { id: agent.id, tenantId }, data: { enabled } });
  await recordChange({
    event: "agent.updated",
    target: { type: "Agent", id: agent.id, label: agent.name },
    before: { enabled: agent.enabled },
    after: { enabled },
    meta,
  });
  return { ok: true };
}

export const BEHAVIOR_FIELDS = ["listenAudio", "stopOnEmoji", "speakReplies"] as const;
export type BehaviorField = (typeof BEHAVIOR_FIELDS)[number];

/** Comportamento de conversa (colunas do Agent). `speakReplies` exige voz gravada. */
export async function setAgentBehaviorCore(
  tenantId: string,
  agent: AgentRef & Record<BehaviorField, boolean>,
  field: BehaviorField,
  enabled: boolean,
  meta?: Record<string, unknown>,
): Promise<CoreResult> {
  if (!BEHAVIOR_FIELDS.includes(field)) {
    return { ok: false, error: "Comportamento inválido" };
  }

  // Ligar "responder com áudio" sem voz gravada não quebra nada (a resposta sai
  // em texto), mas o toggle ligado prometeria algo que não acontece. Recusar
  // aqui é o que faz a tela contar a verdade.
  if (field === "speakReplies" && enabled) {
    if (!isFishAudioConfigured()) {
      return { ok: false, error: "A resposta em áudio não está disponível nesta instalação." };
    }
    const voice = await prisma.agent.findUnique({
      where: { id: agent.id, tenantId },
      select: { voiceId: true },
    });
    if (!voice?.voiceId) {
      return { ok: false, error: "Grave a voz do agente antes de ligar a resposta em áudio." };
    }
  }

  await prisma.agent.update({ where: { id: agent.id, tenantId }, data: { [field]: enabled } });

  await recordChange({
    event: "agent.behavior_updated",
    target: { type: "Agent", id: agent.id, label: agent.name },
    before: { [field]: agent[field] },
    after: { [field]: enabled },
    meta,
  });
  return { ok: true };
}

/** Liga/desliga uma ação do agente, respeitando o teto de ações do plano. */
export async function setActionEnabledCore(
  tenantId: string,
  agent: AgentRef,
  key: ActionKey,
  enabled: boolean,
  meta?: Record<string, unknown>,
): Promise<CoreResult> {
  const def = ACTION_BY_KEY[key];
  if (!def) return { ok: false, error: "Ação inválida" };
  if (def.status === "disabled") {
    return { ok: false, error: "Esta ação está desativada por enquanto." };
  }

  if (enabled) {
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
    const limit = planOf(tenant?.planKey).maxActiveActions;
    // Teto por agente: cada agente tem seu próprio orçamento de ações.
    const active = await prisma.tenantAction.count({ where: { tenantId, agentId: agent.id, enabled: true } });
    if (active >= limit) {
      return { ok: false, error: `Seu plano permite ${limit} ações por agente. Desative uma antes.` };
    }
  }

  const previous = await prisma.tenantAction.findUnique({
    where: { tenantId, agentId_key: { agentId: agent.id, key } },
    select: { id: true, enabled: true },
  });

  const saved = await prisma.tenantAction.upsert({
    where: { tenantId, agentId_key: { agentId: agent.id, key } },
    create: { tenantId, agentId: agent.id, key, enabled },
    update: { enabled },
  });

  await recordChange({
    event: "agent.action_toggled",
    // O alvo é a linha de TenantAction, não o agente: é ela que um undo
    // regrava. `targetLabel` fica com o nome legível da ação para o log não
    // virar "TenantAction ckx…" na tela.
    target: { type: "TenantAction", id: saved.id, label: `${def.label} · ${agent.name}` },
    before: { enabled: previous?.enabled ?? false },
    after: { enabled },
    meta: { ...meta, acao: key, agente: agent.name },
  });
  return { ok: true };
}
