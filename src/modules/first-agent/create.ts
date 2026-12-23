/**
 * Cria o agente que o Fluxo B vai preencher: nome provisório, desligado e
 * sem nada do que o dono ainda vai dizer (nome, público, número). Mesmo
 * limite de plano de /agentes. Na cópia, só confere que o agente de origem é
 * da conta; o conteúdo vem depois, pelo assistente (`copyBriefFrom`).
 */
import type { FlowEntry } from "@/modules/agent-brief/types";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/modules/audit/log";
import { createAgent, getAgentOwned, getAgentUsage } from "@/modules/agents/manage";
import { countForEntry } from "./drafts";
import { NEW_AGENT_NAME, createPath, pickEntry } from "./entry";

export type CreatedDraft = { ok: true; agentId: string; entry: FlowEntry; path: string } | { ok: false; error: string };

export async function createDraftAgent(tenantId: string, opts: { copyFromAgentId?: string } = {}): Promise<CreatedDraft> {
  const source = opts.copyFromAgentId ? await getAgentOwned(tenantId, opts.copyFromAgentId) : null;
  if (opts.copyFromAgentId && !source) return { ok: false, error: "Agente não encontrado." };

  const usage = await getAgentUsage(tenantId);
  if (!usage.canCreate) return { ok: false, error: `Seu plano permite ${usage.limit} agente(s). Exclua um ou mude de plano.` };

  // Conta antes de criar: o agente novo não entra na conta.
  const entry: FlowEntry = source ? "copia" : pickEntry(await countForEntry(tenantId));
  const created = await createAgent(tenantId, NEW_AGENT_NAME);
  // `createAgent` nasce ligado; rascunho nunca responde contato real.
  await prisma.agent.update({ where: { id: created.id, tenantId }, data: { enabled: false } });
  await recordAudit({
    event: "agent.created",
    target: { type: "Agent", id: created.id, label: created.name },
    after: { name: created.name, enabled: false },
    meta: { via: "criar-agente", entrada: entry, ...(source ? { copiedFrom: source.id } : {}) },
  });
  return { ok: true, agentId: created.id, entry, path: createPath(created.id, entry, source?.id) };
}
