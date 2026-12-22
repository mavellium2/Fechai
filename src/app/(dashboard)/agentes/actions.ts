"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { payloadTooLarge } from "@/lib/rate-limit";
import { planOf } from "@/modules/billing/plans";
import { applyPersonaAnswers, personaSchema, rulesSchema } from "@/modules/agent-engine/persona-apply";
import { ACTION_BY_KEY, type ActionKey } from "@/modules/agent-engine/actions";
import { createAgent, getAgentUsage } from "@/modules/agents/manage";
import { validateVariableDefinitions, type VariableDefinition } from "@/modules/crm/variables";
import { isFishAudioConfigured } from "@/modules/voice/fish";
import { recordAudit, recordChange, recordDeletion } from "@/modules/audit/log";
import { MAX_AGENT_PACKAGE_BYTES, parseAgentPackage } from "@/modules/agent-engine/agent-package";
import { buildAgentPackage, createAgentFromPackage } from "@/modules/agent-engine/transfer";
import { type Result, requireAgent, revalidateAgent } from "./agent-guard";

export type AgentCopyResult = Result & { agentId?: string; warnings?: string[] };

export async function saveAgentVariables(agentId: string, definitions: VariableDefinition[]): Promise<Result> {
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado." };
  const parsed = z.array(z.object({ key: z.string(), description: z.string() })).safeParse(definitions);
  if (!parsed.success) return { ok: false, error: "Variáveis inválidas." };
  const error = validateVariableDefinitions(parsed.data);
  if (error) return { ok: false, error };
  const normalized = parsed.data.map(({ key, description }) => ({ key: key.trim().toLowerCase(), description: description.trim() }));
  await prisma.agent.updateMany({ where: { id: agentId, tenantId }, data: { variableDefinitions: normalized } });
  revalidatePath(`/agentes/${agentId}`);
  return { ok: true, info: "Variáveis salvas." };
}

// ---------------------------------------------------------------- agentes

const nameSchema = z.string().trim().min(1, "Dê um nome ao agente").max(60, "Nome muito longo");

/** Cria um agente e leva direto ao passo a passo dele. */
export async function createAgentAction(_prev: Result | null, formData: FormData): Promise<Result> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };

  const { tenantId } = await requirePermission("agentes:configurar");
  const parsed = nameSchema.safeParse(formData.get("name"));
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message };

  // Limite revalidado no servidor: a UI já esconde o botão, mas ela não é a
  // única linha de defesa (mesma regra do teto de ações).
  const usage = await getAgentUsage(tenantId);
  if (!usage.canCreate) {
    return {
      ok: false,
      error: `Seu plano permite ${usage.limit} agente(s). Exclua um ou mude de plano.`,
    };
  }

  const agent = await createAgent(tenantId, parsed.data);

  await recordAudit({
    event: "agent.created",
    target: { type: "Agent", id: agent.id, label: agent.name },
    after: { name: agent.name },
  });

  revalidatePath("/agentes");
  redirect(`/agentes/${agent.id}`);
}

/** Duplica toda a configuração do agente dentro da própria empresa. */
export async function duplicateAgent(agentId: string): Promise<AgentCopyResult> {
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado" };

  const portable = await buildAgentPackage(agent.id, tenantId);
  if (!portable) return { ok: false, error: "Agente não encontrado" };

  const result = await createAgentFromPackage({
    tenantId,
    package: portable,
    name: `${agent.name} (cópia)`,
  });
  if (!result.ok) return result;

  await recordAudit({
    event: "agent.created",
    target: { type: "Agent", id: result.agentId, label: result.name },
    after: { name: result.name, copiedFrom: agent.id },
    meta: { operation: "duplicate", warnings: result.warnings },
  });

  revalidatePath("/agentes");
  return {
    ok: true,
    agentId: result.agentId,
    warnings: result.warnings,
    info: result.warnings.length
      ? `Agente duplicado. ${result.warnings.join(" ")}`
      : "Agente duplicado com toda a configuração.",
  };
}

/** Importa um pacote baixado anteriormente e abre a cópia para revisão. */
export async function importAgentAction(
  _prev: AgentCopyResult | null,
  formData: FormData,
): Promise<AgentCopyResult> {
  const { tenantId } = await requirePermission("agentes:configurar");
  const tooLarge = payloadTooLarge(formData, MAX_AGENT_PACKAGE_BYTES);
  if (tooLarge) return { ok: false, error: "O arquivo do agente pode ter no máximo 45MB." };

  const file = formData.get("agentPackage");
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: "Selecione um arquivo de agente para importar." };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(await file.text());
  } catch {
    return { ok: false, error: "O arquivo selecionado não contém um JSON válido." };
  }
  const parsed = parseAgentPackage(raw);
  if (!parsed.ok) return parsed;

  const result = await createAgentFromPackage({ tenantId, package: parsed.data });
  if (!result.ok) return result;

  await recordAudit({
    event: "agent.created",
    target: { type: "Agent", id: result.agentId, label: result.name },
    after: { name: result.name, imported: true },
    meta: {
      operation: "import",
      sourceTenant: parsed.data.source?.tenantName,
      warnings: result.warnings,
    },
  });

  revalidatePath("/agentes");
  redirect(`/agentes/${result.agentId}`);
}

export async function renameAgent(agentId: string, name: string): Promise<Result> {
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado" };

  const parsed = nameSchema.safeParse(name);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message };

  await prisma.agent.update({ where: { id: agent.id, tenantId }, data: { name: parsed.data } });

  await recordChange({
    event: "agent.updated",
    target: { type: "Agent", id: agent.id, label: agent.name },
    before: { name: agent.name },
    after: { name: parsed.data },
  });

  revalidateAgent(agent.id);
  return { ok: true, info: "Nome atualizado." };
}

/**
 * Marca quem atende o número de WhatsApp da conta. Enquanto o número for um só
 * (ver CHANGELOG), promover um agente rebaixa o anterior — nunca dois
 * principais, nunca nenhum.
 */
export async function setPrimaryAgent(agentId: string): Promise<Result> {
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado" };

  await prisma.$transaction([
    prisma.agent.updateMany({ where: { tenantId }, data: { isPrimary: false } }),
    prisma.agent.update({ where: { tenantId, id: agent.id }, data: { isPrimary: true } }),
  ]);

  await recordChange({
    event: "agent.updated",
    target: { type: "Agent", id: agent.id, label: agent.name },
    before: { isPrimary: agent.isPrimary },
    after: { isPrimary: true },
  });

  revalidateAgent(agent.id);
  return { ok: true, info: `${agent.name} agora atende o WhatsApp.` };
}

/**
 * Liga/desliga o agente. Desligado ele para de responder aos CLIENTES (WhatsApp
 * e widget do site) sem perder nada do que foi configurado — a alternativa que
 * existia era excluir o agente ou desconectar o WhatsApp da conta inteira.
 *
 * O chat de teste é a exceção e segue respondendo (`skipEnabledCheck` em
 * `runAgentTurn`): desligar é justamente o que se faz para mexer no agente, e
 * um sandbox mudo obrigava a religar — voltando a atender cliente de verdade —
 * só para conferir a mudança.
 */
export async function setAgentEnabled(agentId: string, enabled: boolean): Promise<Result> {
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado" };

  await prisma.agent.update({ where: { id: agent.id, tenantId }, data: { enabled } });

  await recordChange({
    event: "agent.updated",
    target: { type: "Agent", id: agent.id, label: agent.name },
    before: { enabled: agent.enabled },
    after: { enabled },
  });

  revalidateAgent(agent.id);
  revalidatePath("/conversas");
  return {
    ok: true,
    info: enabled
      ? `${agent.name} voltou a responder.`
      : `${agent.name} parou de responder aos clientes. No chat de teste ele continua respondendo.`,
  };
}

/**
 * Liga/desliga um comportamento de conversa do agente (passo Comportamento):
 * `listenAudio` (ouvir mensagens de voz), `stopOnEmoji` (pausar quando um
 * atendente reage pelo número da empresa) e `speakReplies` (responder em áudio). São colunas
 * do Agent, não ações com limite de plano — por isso não passam por
 * `setActionEnabled`.
 */
const BEHAVIOR_FIELDS = ["listenAudio", "stopOnEmoji", "speakReplies"] as const;

type BehaviorField = (typeof BEHAVIOR_FIELDS)[number];

export async function setAgentBehavior(
  agentId: string,
  field: BehaviorField,
  enabled: boolean,
): Promise<Result> {
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado" };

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
  });

  revalidateAgent(agent.id);
  return { ok: true, info: "Comportamento atualizado." };
}

/** Exclui o agente depois de transferir suas conversas para outro agente ativo. */
export async function deleteAgent(agentId: string): Promise<Result> {
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado" };

  const total = await prisma.agent.count({ where: { tenantId, archived: false } });
  if (total <= 1) {
    return { ok: false, error: "Sua conta precisa de pelo menos um agente." };
  }

  const replacement = await prisma.agent.findFirst({
    where: { tenantId, id: { not: agent.id }, archived: false, enabled: true },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    select: { id: true },
  });
  if (!replacement) {
    return { ok: false, error: "Ative outro agente antes de excluir este. As conversas precisam de alguém para atendê-las." };
  }

  // Snapshot ANTES do delete: depois não há mais o que ler, e é este JSON que
  // o admin usa para restaurar o agente com o mesmo id em /admin/configuracoes/historico. O que
  // não volta junto são os filhos apagados em cascade (documentos, ações) —
  // a tela do log avisa isso antes de confirmar.
  await recordDeletion({
    event: "agent.deleted",
    target: { type: "Agent", id: agent.id, label: agent.name },
    snapshot: {
      id: agent.id,
      tenantId,
      name: agent.name,
      systemPrompt: agent.systemPrompt,
      objective: agent.objective,
      personaDraft: agent.personaDraft,
      enabled: agent.enabled,
      listenAudio: agent.listenAudio,
      stopOnEmoji: agent.stopOnEmoji,
      speakReplies: agent.speakReplies,
      isPrimary: agent.isPrimary,
      archived: agent.archived,
    },
  });

  await prisma.$transaction(async (tx) => {
    await tx.conversation.updateMany({
      where: { tenantId, agentId: agent.id },
      data: { agentId: replacement.id },
    });
    if (agent.isPrimary) {
      await tx.agent.update({ where: { tenantId, id: replacement.id }, data: { isPrimary: true } });
    }
    await tx.agent.delete({ where: { tenantId, id: agent.id } });
  });

  revalidatePath("/agentes");
  revalidatePath("/conversas");
  revalidatePath("/inicio");
  return { ok: true, info: "Agente excluído." };
}

// ---------------------------------------------------------------- persona

// Os schemas e a gravação moram em `persona-apply.ts`, compartilhados com a
// aprovação de propostas do MCP: o comportamento é um só.

export async function savePersona(_prev: Result | null, formData: FormData): Promise<Result> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };

  const agentId = String(formData.get("agentId") ?? "");
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado" };

  const parsed = personaSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  }

  // `avoid` não faz mais parte deste formulário (virou o passo Regras, com
  // sua própria action) — tira da resposta em vez de confiar no `.default("")`
  // do schema, que apagaria as regras a cada save de persona. `applyPersonaAnswers`
  // mantém o `avoid` que já estava salvo.
  const { avoid: _formAvoid, ...answers } = parsed.data;
  void _formAvoid;

  const applied = await applyPersonaAnswers(tenantId, agent.id, answers, null);
  if (!applied.ok) return { ok: false, error: "Agente não encontrado" };

  revalidateAgent(agent.id);
  return { ok: true, info: "Persona salva." };
}

/**
 * Regras (`avoid`) têm a própria action porque o formulário de Regras não
 * carrega os outros campos de persona no DOM — reaproveitar `personaSchema`
 * faria o resto da persona cair no `.default("")` e ser apagado.
 */
export async function saveRules(_prev: Result | null, formData: FormData): Promise<Result> {
  const tooLarge = payloadTooLarge(formData);
  if (tooLarge) return { ok: false, error: tooLarge };

  const agentId = String(formData.get("agentId") ?? "");
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado" };

  const parsed = rulesSchema.safeParse({ rules: formData.get("rules") });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos" };
  }

  const applied = await applyPersonaAnswers(tenantId, agent.id, { avoid: parsed.data.rules }, null);
  if (!applied.ok) return { ok: false, error: "Agente não encontrado" };

  revalidateAgent(agent.id);
  return { ok: true, info: "Regras salvas." };
}

// ----------------------------------------------------------------- ações

export async function setActionEnabled(
  agentId: string,
  key: ActionKey,
  enabled: boolean,
): Promise<Result> {
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado" };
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
    meta: { acao: key, agente: agent.name },
  });

  revalidateAgent(agent.id);
  return { ok: true };
}
