"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/components/ui/toast/types";
import { requireProductAccess } from "@/lib/require-product";
import { PermissionDeniedError, requirePermission } from "@/lib/session";
import { saveRetentionPolicy } from "@/modules/privacy/retention-policy";
import { RETENTION_THRESHOLD_FIELDS } from "@/modules/privacy/retention-shape";

export async function updateRetentionDraft(_previous: ActionResult | null, form: FormData): Promise<ActionResult> {
  const access = await requirePermission("conta:gerenciar").catch((error: unknown) => {
    if (error instanceof PermissionDeniedError) return null;
    throw error;
  });
  const member = access?.member;
  if (!access || !member || member.teamRole !== "OWNER" || member.impersonating
    || member.actorUserId !== member.userId || member.tenantId !== access.tenantId) {
    return { ok: false, code: "forbidden", error: "Somente o Dono da conta pode definir os prazos de simulação." };
  }
  await requireProductAccess();

  const thresholds = Object.fromEntries(RETENTION_THRESHOLD_FIELDS.map((field) => {
    const value = form.getAll(field);
    const text = value.length === 1 && typeof value[0] === "string" ? value[0].trim() : undefined;
    return [field, text === "" ? null : text && /^\d+$/.test(text) ? Number(text) : undefined];
  }));
  const result = await saveRetentionPolicy(access.tenantId, member, thresholds);
  if (!result.ok) return result;
  revalidatePath("/configuracoes/retencao");
  return { ok: true, info: "Prazos de simulação salvos." };
}
