"use server";

import { requirePermission } from "@/lib/session";
import { getAgentOwned } from "@/modules/agents/manage";
import * as service from "@/modules/agent-assistant/service";
import { getCapability, listCapabilities } from "@/modules/agent-assistant/catalog";
import { prismaHistory, type ChatEntry } from "@/modules/agent-assistant/chat/history";
import { completeAssistant } from "@/modules/agent-assistant/chat/llm";
import { runAssistantTurn, MAX_TEXT } from "@/modules/agent-assistant/chat/turn";
import { MAX_ATTACHMENT_CHARS, withAttachment, type Attachment } from "@/modules/agent-assistant/chat/attachment";
import { ensureFlowGreeting } from "@/modules/agent-assistant/flow/greeting";
import type { FlowInput } from "@/modules/agent-brief/types";
import type { Actor, ChangeView, ServiceResult } from "@/modules/agent-assistant/types";
import { rebuildIfNeeded } from "@/modules/agent-builder";
import { logProtectedFailure } from "@/lib/protected-log";
import { revalidateAgent } from "./agent-guard";

export type AssistantState = { messages: ChatEntry[]; changes: ChangeView[] };
export type AssistantResult = { ok: true; info?: string; messages?: ChatEntry[]; change?: ChangeView | null; changes?: ChangeView[] } | { ok: false; error: string };
export type ChangeResult = { ok: true; info: string; change: ChangeView } | { ok: false; error: string };

/**
 * Conta e usuário vêm da sessão e o agente precisa ser da conta (404 lógico
 * para os de outras): nada disso é argumento do modelo.
 */
async function actorFor(agentId: string): Promise<{ actor: Actor; agentName: string } | null> {
  const { session, tenantId } = await requirePermission("agentes:configurar");
  const agent = await getAgentOwned(tenantId, agentId);
  if (!agent) return null;
  return { actor: { tenantId, userId: session.user.id, agentId: agent.id }, agentName: agent.name };
}

const NOT_FOUND = { ok: false, error: "Agente não encontrado." } as const;

async function changeResult(agentId: string, result: ServiceResult<ChangeView>, info: string): Promise<ChangeResult> {
  if (!result.ok) return { ok: false, error: result.error };
  revalidateAgent(agentId);
  return { ok: true, info, change: result.value };
}

const ENTRIES = ["primeiro", "novo", "copia"] as const;

/**
 * `flow` só aceita o modo de criação (`agent_flow`) ou o apelido antigo
 * "first_agent" (= entrada "primeiro"); qualquer outro valor é ignorado.
 * A cópia só vale com um agente da própria conta.
 */
async function parseFlow(tenantId: string, flow: unknown): Promise<FlowInput | null> {
  if (flow === "first_agent") return { mode: "agent_flow", entry: "primeiro" };
  const raw = flow as Partial<FlowInput> | null | undefined;
  if (!raw || raw.mode !== "agent_flow" || !ENTRIES.includes(raw.entry as never)) return null;
  if (raw.entry !== "copia") return { mode: "agent_flow", entry: raw.entry as FlowInput["entry"] };
  const source = typeof raw.copyFromAgentId === "string" ? await getAgentOwned(tenantId, raw.copyFromAgentId) : null;
  return source ? { mode: "agent_flow", entry: "copia", copyFromAgentId: source.id } : { mode: "agent_flow", entry: "novo" };
}

export async function loadAssistantHistory(agentId: string, flow?: FlowInput | "first_agent"): Promise<AssistantResult> {
  const ctx = await actorFor(agentId);
  if (!ctx) return NOT_FOUND;
  // Criação de agente: o assistente abre a conversa (só grava se o histórico está vazio).
  const parsed = await parseFlow(ctx.actor.tenantId, flow);
  if (parsed) await ensureFlowGreeting(ctx.actor, parsed.entry, parsed.copyFromAgentId);
  const [messages, changes] = await Promise.all([prismaHistory.load(ctx.actor), service.listChanges(ctx.actor, 30)]);
  return { ok: true, messages, changes };
}

export async function sendAssistantMessage(agentId: string, text: string, flow?: FlowInput | "first_agent", attachment?: Attachment | null): Promise<AssistantResult> {
  const ctx = await actorFor(agentId);
  if (!ctx) return NOT_FOUND;
  const typed = String(text ?? "");
  if (typed.length > MAX_TEXT) return { ok: false, error: `Use até ${MAX_TEXT} caracteres por mensagem.` };
  const parsed = await parseFlow(ctx.actor.tenantId, flow);
  const turn = await runAssistantTurn(ctx.actor, withAttachment(typed, attachment), {
    service,
    listCapabilities,
    getCapability: (key: string) => getCapability(key) ?? undefined,
    complete: completeAssistant,
    history: prismaHistory,
    agentName: ctx.agentName,
  }, { ...(parsed ? { mode: "agent_flow" as const, entry: parsed.entry } : {}), ...(attachment?.text ? { maxText: MAX_TEXT + MAX_ATTACHMENT_CHARS + 400 } : {}) });
  return turn.ok ? { ok: true, messages: turn.messages, change: turn.change } : turn;
}

export async function applyAssistantChange(agentId: string, changeId: string, confirmed = false): Promise<ChangeResult> {
  const ctx = await actorFor(agentId);
  if (!ctx) return NOT_FOUND;
  const applied = await service.applyChange(ctx.actor, String(changeId), { confirmed: confirmed === true });
  // Persona e regras só marcam "refazer"; o prompt é reconstruído aqui. Falha não desfaz a mudança.
  if (applied.ok) await rebuildIfNeeded(ctx.actor.tenantId, ctx.actor.agentId).catch(() => logProtectedFailure("[assistente] reconstrução do prompt falhou"));
  return changeResult(agentId, applied, "Mudança aplicada.");
}

export async function undoAssistantChange(agentId: string, changeId: string): Promise<ChangeResult> {
  const ctx = await actorFor(agentId);
  if (!ctx) return NOT_FOUND;
  return changeResult(agentId, await service.undoChange(ctx.actor, String(changeId)), "Mudança desfeita.");
}

export async function rejectAssistantChange(agentId: string, changeId: string): Promise<ChangeResult> {
  const ctx = await actorFor(agentId);
  if (!ctx) return NOT_FOUND;
  return changeResult(agentId, await service.rejectChange(ctx.actor, String(changeId)), "Mudança cancelada.");
}
