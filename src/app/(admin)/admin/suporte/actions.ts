"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/components/ui/toast/types";
import { requireSuperadmin } from "@/lib/session";
import { currentSupportAccess } from "@/modules/admin/support-access";
import { requestSupportConversationAccess } from "@/modules/admin/support-conversation-access";
import { enableSupportWrite, updateSupportClinicName } from "@/modules/admin/support-write";

async function supportActor() {
  const { user } = await requireSuperadmin({ allowSupport: true });
  return { id: user.id, email: user.email ?? null };
}

export async function requestConversationApproval(): Promise<ActionResult> {
  const actor = await supportActor();
  const access = await currentSupportAccess(actor.id);
  if (!access) return { ok: false, error: "Abra uma sessão de suporte válida." };
  const result = await requestSupportConversationAccess(actor, access);
  if (!result.ok) return result;
  revalidatePath("/admin/suporte");
  return { ok: true, info: result.created ? "Pedido disponível no painel do Dono." : "Este chamado já tem um pedido vigente." };
}

export async function grantSupportWrite(_previous: ActionResult | null, form: FormData): Promise<ActionResult> {
  const result = await enableSupportWrite(await supportActor(), form.get("reason"));
  if (result.ok) revalidatePath("/admin/suporte");
  return result;
}

export async function saveSupportClinicName(_previous: ActionResult | null, form: FormData): Promise<ActionResult> {
  const result = await updateSupportClinicName(await supportActor(), form.get("clinicName"));
  if (result.ok) {
    revalidatePath("/admin/suporte");
    revalidatePath("/admin/clientes");
  }
  return result;
}
