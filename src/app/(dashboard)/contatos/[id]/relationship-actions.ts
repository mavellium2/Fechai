"use server";

import { revalidatePath } from "next/cache";
import { LeadOriginChannel } from "@prisma/client";
import { payloadTooLarge } from "@/lib/rate-limit";
import { requirePermission } from "@/lib/session";
import { linkContacts, saveRelationship, searchContactsToLink, unlinkContacts } from "@/modules/contacts/relationship";
import { memberUnitScope } from "@/modules/units/units";

type Result = { ok: boolean; error?: string; info?: string };

const GONE = "Contato não encontrado.";
const field = (form: FormData, name: string) => String(form.get(name) ?? "");

async function attendant() {
  const { tenantId, session, member } = await requirePermission("conversas:atender");
  return { tenantId, userId: session?.user.id, scope: await memberUnitScope(tenantId, member) };
}

function revalidate() {
  revalidatePath("/contatos");
  revalidatePath("/contatos/[id]", "page");
}

export async function saveContactRelationship(_prev: Result | null, form: FormData): Promise<Result> {
  const tooLarge = payloadTooLarge(form);
  if (tooLarge) return { ok: false, error: tooLarge };
  const { tenantId, userId, scope } = await attendant();
  const origin = field(form, "origin");
  const result = await saveRelationship({
    tenantId, leadId: field(form, "leadId"), scope, actorUserId: userId,
    ownerUserId: field(form, "ownerUserId") || null,
    origin: Object.hasOwn(LeadOriginChannel, origin) ? origin as LeadOriginChannel : undefined,
    optedOut: form.get("optedOut") === "on",
  });
  if (result === "not_found") return { ok: false, error: GONE };
  if (result === "invalid") return { ok: false, error: "Confira o responsável e a origem escolhidos." };
  revalidate();
  return { ok: true, info: result === "saved" ? "Relacionamento salvo." : "Nada mudou." };
}

const LINK_ERRORS = {
  not_found: GONE,
  invalid: "Escolha a pessoa e o tipo de ligação.",
  exists: "Essas duas pessoas já têm essa ligação.",
  has_referrer: "Já está registrado quem indicou. Remova a ligação atual para trocar.",
};

export async function addContactLink(_prev: Result | null, form: FormData): Promise<Result> {
  const { tenantId, scope } = await attendant();
  const result = await linkContacts({ tenantId, scope, leadId: field(form, "leadId"), otherId: field(form, "otherId"), choice: field(form, "choice") });
  if (result !== "linked") return { ok: false, error: LINK_ERRORS[result] };
  revalidate();
  return { ok: true, info: "Ligação salva." };
}

export async function removeContactLink(leadId: string, linkId: string): Promise<Result> {
  const { tenantId, scope } = await attendant();
  if (typeof leadId !== "string" || typeof linkId !== "string" || !await unlinkContacts({ tenantId, leadId, linkId, scope })) {
    return { ok: false, error: "Ligação não encontrada." };
  }
  revalidate();
  return { ok: true, info: "Ligação removida." };
}

export async function findContactsToLink(leadId: string, term: string) {
  const { tenantId, scope } = await attendant();
  if (typeof leadId !== "string" || typeof term !== "string") return [];
  return searchContactsToLink({ tenantId, leadId, term, scope });
}
