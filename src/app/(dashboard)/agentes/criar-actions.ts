"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/session";
import { activateAgentById, keepAsDraft } from "@/modules/first-agent/activate";
import { createDraftAgent } from "@/modules/first-agent/create";
import { type Result, requireAgent, revalidateAgent } from "./agent-guard";

export type StartResult = Result & { path?: string };

/** "Criar agente": cria o rascunho e leva ao chat de criação. Só dono e administrador (`agentes:configurar`). */
// Assinatura de `useActionState`: os dois argumentos existem, mas o rascunho não precisa deles.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function startNewAgentAction(_prev: Result | null, _formData: FormData): Promise<Result> {
  const { tenantId } = await requirePermission("agentes:configurar");
  const created = await createDraftAgent(tenantId);
  if (!created.ok) return { ok: false, error: created.error };
  revalidatePath("/agentes");
  redirect(created.path);
}

/** "Copiar e ajustar": cria o rascunho a partir de um agente da conta; o chat traz as tarefas, os limites e o tom. */
export async function startCopyAgentAction(agentId: string): Promise<StartResult> {
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado." };
  const created = await createDraftAgent(tenantId, { copyFromAgentId: agent.id });
  if (!created.ok) return { ok: false, error: created.error };
  revalidatePath("/agentes");
  return { ok: true, path: created.path, info: "Cópia criada como rascunho." };
}

/** "Ativar": o agente passa a responder contatos reais. O servidor confere os bloqueios e o número de novo. */
export async function activateAgentAction(agentId: string): Promise<Result> {
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado." };
  const result = await activateAgentById(tenantId, agent.id);
  if (!result.ok) return { ok: false, error: result.error };
  revalidateAgent(agent.id);
  revalidatePath("/integracoes");
  return { ok: true, info: result.already ? "O agente já estava ativo." : "Agente ativado." };
}

/** "Conectar depois": guarda como rascunho e libera o painel. */
export async function saveDraftAction(agentId: string): Promise<Result> {
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado." };
  const result = await keepAsDraft(tenantId, agent.id);
  if (!result.ok) return { ok: false, error: result.error };
  revalidateAgent(agent.id);
  return { ok: true, info: "Salvo como rascunho. Você continua de onde parou." };
}
