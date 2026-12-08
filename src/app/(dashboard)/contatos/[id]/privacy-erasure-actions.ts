"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/components/ui/toast/types";
import { hasPermission } from "@/lib/permissions";
import { logProtectedFailure } from "@/lib/protected-log";
import { requireProductAccess } from "@/lib/require-product";
import { PermissionDeniedError, requirePermission } from "@/lib/session";
import { requestContactErasure } from "@/modules/contacts/privacy-erasure-request";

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
