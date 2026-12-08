"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/components/ui/toast/types";
import { PermissionDeniedError, requirePermission } from "@/lib/session";
import { decideSupportConversationAccess, setSupportConversationPolicy } from "@/modules/admin/support-conversation-access";

const decisionMessages = {
  APPROVED: "Acesso aprovado até o prazo do pedido.",
  DENIED: "Pedido de acesso recusado.",
  REVOKED: "Acesso revogado.",
} as const;

async function supportOwner() {
  try {
    const { session, member, tenantId } = await requirePermission("conta:gerenciar");
    if (member.impersonating || member.actorUserId !== member.userId) return null;
    return { id: member.userId, email: session.user.email ?? null, tenantId };
  } catch (error) {
    if (error instanceof PermissionDeniedError) return null;
    throw error;
  }
}

function refreshSupportApprovals() {
  revalidatePath("/configuracoes/acesso-suporte");
  revalidatePath("/inicio");
}

export async function updateSupportConversationPolicy(_previous: ActionResult | null, form: FormData): Promise<ActionResult> {
  const owner = await supportOwner();
  if (!owner) return { ok: false, code: "forbidden", error: "Somente o Dono da conta pode alterar a aprovação do suporte." };

  const required = form.get("required");
  if (required !== "true" && required !== "false") {
    return { ok: false, code: "validation", error: "Escolha se o acesso do suporte exige aprovação." };
  }

  const result = await setSupportConversationPolicy(owner, required === "true");
  if (!result.ok) return result;
  refreshSupportApprovals();
  return { ok: true, info: required === "true" ? "A aprovação voltou a ser obrigatória." : "A aprovação prévia foi dispensada." };
}

export async function reviewSupportConversationRequest(_previous: ActionResult | null, form: FormData): Promise<ActionResult> {
  const owner = await supportOwner();
  if (!owner) return { ok: false, code: "forbidden", error: "Somente o Dono da conta pode revisar um pedido de acesso do suporte." };

  const requestId = form.get("requestId");
  const decision = form.get("decision");
  if (typeof requestId !== "string" || !/^[a-z0-9_-]{1,128}$/i.test(requestId)
    || (decision !== "APPROVED" && decision !== "DENIED" && decision !== "REVOKED")) {
    return { ok: false, code: "validation", error: "Pedido ou decisão inválida." };
  }

  const result = await decideSupportConversationAccess(owner, requestId, decision);
  if (!result.ok) return result;
  refreshSupportApprovals();
  return { ok: true, info: decisionMessages[decision] };
}
