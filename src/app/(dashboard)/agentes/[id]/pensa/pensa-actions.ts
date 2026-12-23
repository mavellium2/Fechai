"use server";

import { revalidatePath } from "next/cache";
import { rollbackPromptVersion } from "@/modules/agent-builder";
import { type Result, requireAgent } from "../../agent-guard";

/** "Voltar a esta versão": o prompt guardado vira o atual. O dono nunca edita o texto direto. */
export async function rollbackPromptAction(agentId: string, version: number): Promise<Result> {
  const { tenantId, agent } = await requireAgent(agentId);
  if (!agent) return { ok: false, error: "Agente não encontrado." };
  if (!Number.isInteger(version) || version < 1) return { ok: false, error: "Versão inválida." };
  const result = await rollbackPromptVersion(tenantId, agent.id, version);
  if (!result.ok) return { ok: false, error: result.error === "not_found" ? "Versão não encontrada." : "Não foi possível voltar a esta versão. Tente de novo." };
  revalidatePath(`/agentes/${agent.id}/pensa`);
  return { ok: true, info: "Voltamos para a versão escolhida." };
}
