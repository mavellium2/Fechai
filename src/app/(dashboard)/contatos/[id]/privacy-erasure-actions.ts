"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/components/ui/toast/types";
import { hasPermission } from "@/lib/permissions";
import { logProtectedFailure } from "@/lib/protected-log";
import { requireProductAccess } from "@/lib/require-product";
import { PermissionDeniedError, requirePermission } from "@/lib/session";
import { requestContactErasure, reviewContactErasure } from "@/modules/contacts/privacy-erasure-request";

type Result = ActionResult & { protocol?: string };
const forbidden: Result = { ok: false, code: "forbidden", error: "Sem permissão para registrar a solicitação." };

export async function saveContactErasureRequest(leadId: string, _previous: Result | null, form: FormData): Promise<Result> {
  const access = await requirePermission("pacientes:lgpd").catch((error: unknown) => {
    if (error instanceof PermissionDeniedError) return null;
    throw error;
  });
  if (!access) return forbidden;
  const { tenantId, member } = access;
  if (member.tenantId !== tenantId || member.impersonating || member.actorUserId !== member.userId
    || !hasPermission(member, "conversas:ver")) return forbidden;
  await requireProductAccess();

  if (typeof leadId !== "string" || !/^[a-z0-9_-]{1,128}$/i.test(leadId)
    || form.getAll("reason").length !== 1 || form.getAll("confirmed").length !== 1 || form.get("confirmed") !== "on") {
    return { ok: false, code: "validation", error: "Escolha o motivo e confirme a verificação da identidade para registrar." };
  }

  const result = await requestContactErasure(tenantId, member, leadId, {
    reason: form.get("reason"),
    confirmed: true,
  }).catch(() => {
    logProtectedFailure("[contatos] falha ao registrar solicitação de eliminação");
    return { ok: false, error: "Não foi possível registrar a solicitação. Tente novamente." } as const;
  });
  if (!result.ok) return result;

  revalidatePath(`/contatos/${leadId}`);
  return { ok: true, protocol: result.protocol, info: "Solicitação registrada para revisão." };
}

export async function saveContactErasureReview(
  leadId: string,
  protocol: string,
  revision: number,
  _previous: ActionResult | null,
  form: FormData,
): Promise<ActionResult> {
  const access = await requirePermission("pacientes:lgpd").catch((error: unknown) => {
    if (error instanceof PermissionDeniedError) return null;
    throw error;
  });
  const member = access?.member;
  if (!access || !member || member.tenantId !== access.tenantId || member.impersonating
    || member.actorUserId !== member.userId || !hasPermission(member, "conversas:ver")
    || (member.teamRole !== "OWNER" && member.teamRole !== "ADMIN")) {
    return { ok: false, code: "forbidden", error: "Somente o Dono ou o Admin pode registrar a revisão." };
  }
  await requireProductAccess();

  const decision = form.get("decision");
  if (typeof leadId !== "string" || !/^[a-z0-9_-]{1,128}$/i.test(leadId)
    || (decision !== "APPROVE" && decision !== "RETURN_FOR_REVIEW")
    || form.getAll("decision").length !== 1 || form.getAll("confirmed").length !== 1 || form.get("confirmed") !== "on"
    || form.getAll("reference").length > 1 || form.getAll("returnReason").length > 1) {
    return { ok: false, code: "validation", error: "Escolha uma decisão e confirme a revisão." };
  }

  const result = await reviewContactErasure(access.tenantId, member, leadId, {
    protocol, revision, decision, reference: form.get("reference"), returnReason: form.get("returnReason"), confirmed: true,
  });
  if (!result.ok) return result;

  revalidatePath(`/contatos/${leadId}`);
  return { ok: true, info: decision === "APPROVE" ? "Aprovação registrada." : "Solicitação devolvida para revisão." };
}
