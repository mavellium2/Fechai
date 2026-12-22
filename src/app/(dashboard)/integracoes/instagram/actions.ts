"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/session";
import { resolveUnitId } from "@/modules/units/units";
import { disconnectInstagram, setInstagramAgentReplies } from "@/modules/instagram/connection";

type InstagramActionResult = { ok: boolean; error?: string; info?: string };

/** Liga/desliga a resposta automática do agente no Direct desta unidade. */
export async function setInstagramReplies(enabled: boolean, requestedUnit?: string): Promise<InstagramActionResult> {
  const { tenantId } = await requirePermission("integracoes:gerenciar");
  if (typeof enabled !== "boolean") return { ok: false, error: "Pedido inválido." };
  const unitId = await resolveUnitId(tenantId, requestedUnit);
  try {
    await setInstagramAgentReplies(tenantId, unitId, enabled);
  } catch (err) {
    console.error("[instagram] falha ao mudar a resposta do agente", err);
    return { ok: false, error: "Não foi possível salvar agora. Tente de novo." };
  }
  revalidatePath("/integracoes", "layout");
  return {
    ok: true,
    info: enabled
      ? "O agente volta a responder o Direct."
      : "O agente não responde mais o Direct. As mensagens continuam chegando em Conversas.",
  };
}

/** Desconecta o Instagram da unidade. As conversas já salvas continuam em Conversas. */
export async function disconnectInstagramAccount(requestedUnit?: string): Promise<InstagramActionResult> {
  const { tenantId } = await requirePermission("integracoes:gerenciar");
  const unitId = await resolveUnitId(tenantId, requestedUnit);
  try {
    await disconnectInstagram(tenantId, unitId);
  } catch (err) {
    console.error("[instagram] falha ao desconectar", err);
    return { ok: false, error: "Não foi possível desconectar agora. Tente de novo." };
  }
  revalidatePath("/integracoes", "layout");
  return { ok: true, info: "Instagram desconectado. As conversas continuam salvas." };
}
