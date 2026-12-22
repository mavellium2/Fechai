"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionResult } from "@/components/ui/toast/types";
import { logProtectedFailure } from "@/lib/protected-log";
import { requireProductAccess } from "@/lib/require-product";
import { PermissionDeniedError, requirePermission } from "@/lib/session";
import { executeContactErasure } from "@/modules/contacts/privacy-erasure";
import { canManageErasure } from "@/modules/contacts/privacy-erasure-request";
import { confirmManualErasure, processErasureDelivery } from "@/modules/contacts/privacy-erasure-delivery";

const forbidden = { ok: false, code: "forbidden", error: "Somente o Dono ou o Admin pode concluir a eliminação." } as const;
const invalid = { ok: false, code: "validation", error: "Confira a referência e a confirmação do protocolo." } as const;
const proceedings = "/contatos/eliminacoes";

async function authorize() {
  const access = await requirePermission("pacientes:lgpd").catch((error: unknown) => {
    if (error instanceof PermissionDeniedError) return null;
    throw error;
  });
  if (!access || !canManageErasure(access.tenantId, access.member)
    || !["OWNER", "ADMIN"].includes(access.member.teamRole)) return null;
  await requireProductAccess();
  return access;
}

export async function eraseContact(
  leadId: string, protocol: string, revision: number, _state: ActionResult | null, form: FormData,
): Promise<ActionResult> {
  const access = await authorize();
  if (!access) return forbidden;
  const reference = form.get("reference");
  if (typeof leadId !== "string" || typeof protocol !== "string" || typeof reference !== "string"
    || form.getAll("reference").length !== 1 || form.getAll("confirmed").length !== 1 || form.get("confirmed") !== "on"
    || form.getAll("suppress").length > 1 || (form.has("suppress") && form.get("suppress") !== "on")) return invalid;
  const result = await executeContactErasure(access.tenantId, access.member, leadId, {
    protocol, revision, reference: reference.trim().toUpperCase(), confirmed: true, suppress: form.has("suppress"),
  });
  if (!result.ok) return result;
  for (const path of ["/contatos", "/crm", "/conversas", "/agenda", "/inicio", proceedings]) revalidatePath(path);
  redirect(proceedings + "?protocolo=" + encodeURIComponent(protocol));
}

export async function updateErasureDelivery(
  protocol: string, _state: ActionResult | null, form: FormData,
): Promise<ActionResult> {
  const access = await authorize();
  if (!access) return forbidden;
  const mode = form.get("action");
  if (typeof protocol !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(protocol)
    || form.getAll("action").length !== 1 || (mode !== "retry" && mode !== "confirm")
    || form.getAll("confirmed").length !== 1 || form.get("confirmed") !== "on") return invalid;
  const run = mode === "retry" ? processErasureDelivery : confirmManualErasure;
  const ok = await run(access.tenantId, access.member, protocol).catch(() => {
    logProtectedFailure("[contatos] falha ao conferir pendências do protocolo");
    return false;
  });
  revalidatePath(proceedings);
  if (!ok) return { ok: false, error: "Ainda há pendências. Confira os acessos dos serviços e tente novamente." };
  return { ok: true, info: mode === "retry" ? "Remoções automáticas conferidas." : "Confirmação registrada." };
}
