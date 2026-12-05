"use server";

import { revalidatePath } from "next/cache";
import { linkSchema, type LinkInput } from "@/modules/client-profile/suppliers";
import { removeLink, saveLink } from "@/modules/client-profile/suppliers-service";
import { z } from "zod";
import { payloadTooLarge } from "@/lib/rate-limit";
import { MAX_AVATAR_BYTES, sniffAvatar } from "@/modules/account/avatar-file";
import { storeAvatar } from "@/modules/account/avatar-store";
import { BRAND_FIELDS, PARTNER_FIELDS, brandSchema, partnersSchema, type BrandInput, type ContextField, type PartnersInput } from "@/modules/client-profile/context";
import { eventSchema, type EventInput } from "@/modules/client-profile/timeline";
import { removeEvent, saveEvent } from "@/modules/client-profile/timeline-service";
import { listPrices, priceSchema, priceText, removePrice, savePrice, type PriceInput } from "@/modules/billing/price-service";
import { saveContext } from "@/modules/client-profile/context-service";
import { saveOwner } from "@/modules/client-profile/summary-service";
import { INSIGHT_KEYS, insightFields, insightSchema, type InsightKey } from "@/modules/client-profile/insights";
import { MAX_MEDIA_BYTES, isMediaKind } from "@/modules/client-profile/media-file";
import { addMedia, removeMedia } from "@/modules/client-profile/media-service";
import { relationshipSchema, type RelationshipInput } from "@/modules/client-profile/relationship";
import { requireSuperadmin } from "@/lib/session";
import { recordAudit } from "@/modules/audit/log";
import { businessSchema, identificationSchema, FIELD_LABELS, type BusinessInput, type IdentificationInput, type ProfileSection } from "@/modules/client-profile/fields";
import { personSchema, type PersonInput } from "@/modules/client-profile/people";
import { addPartners, listPeople, removePerson, savePerson, saveRelationship, setPersonPhoto } from "@/modules/client-profile/people-service";
import { saveProfileSection } from "@/modules/client-profile/service";

type Result = { ok: true; info?: string } | { ok: false; error: string };

async function save(tenantId: string, section: Extract<ProfileSection, "identification" | "business">, input: unknown): Promise<Result> {
  const session = await requireSuperadmin();
  const schema = section === "identification" ? identificationSchema : businessSchema;
  const parsed = schema.safeParse(input);
  if (typeof tenantId !== "string" || !tenantId || !parsed.success) {
    return { ok: false, error: parsed.error?.issues[0]?.message ?? "Dados inválidos." };
  }

  const result = await saveProfileSection({
    tenantId,
    section,
    data: parsed.data,
    source: "admin",
    actor: { id: session.user.id, label: session.user.email ?? session.user.id },
  });
  if (!result.ok) {
    return { ok: false, error: result.problem === "cnpj_taken" ? "Esse CNPJ já está no perfil de outro cliente." : "Cliente não encontrado." };
  }
  if (!result.changed.length) return { ok: true, info: "Nada mudou." };

  await recordAudit({
    event: "admin.client_profile_changed",
    target: { type: "Tenant", id: tenantId },
    meta: { campos: result.changed.map((field) => FIELD_LABELS[field] ?? field) },
    tenantId,
  });
  revalidatePath(`/admin/clientes/${tenantId}`);
  revalidatePath("/admin/clientes");
  return { ok: true };
}

const personRefSchema = z.object({ id: z.string().min(1).nullable(), userId: z.string().min(1).nullable() });
const partnerNamesSchema = z.array(z.string().trim().min(2).max(120)).max(100);

/** Salva a Identificação e leva para a Equipe os sócios que a busca por CNPJ trouxe. */
export async function saveIdentificationAction(tenantId: string, input: IdentificationInput, partners: string[] = []): Promise<Result & { team?: string }> {
  const session = await requireSuperadmin();
  const names = partnerNamesSchema.safeParse(partners);
  if (!names.success) return { ok: false, error: "Lista de sócios inválida." };
  const result = await save(tenantId, "identification", input);
  if (!result.ok || !names.data.length) return result;

  const { added, found } = await addPartners({ tenantId, partners: names.data, actor: actorOf(session.user) });
  if (added.length) await recordTeamChange(tenantId, added.map((name) => `${name} adicionada pelo CNPJ`));
  const team = [
    added.length ? `Adicionados na Equipe: ${added.join(", ")}.` : "Ninguém novo para adicionar na Equipe.",
    found.length ? `Já estavam: ${found.join(", ")}.` : "",
  ].filter(Boolean).join(" ");
  return { ok: true, team };
}

export async function saveBusinessAction(tenantId: string, input: BusinessInput) {
  await requireSuperadmin();
  return save(tenantId, "business", input);
}

const actorOf = (user: { id: string; email?: string | null }) => ({ id: user.id, label: user.email ?? user.id });

async function recordTeamChange(tenantId: string, campos: string[]) {
  await recordAudit({ event: "admin.client_profile_changed", target: { type: "Tenant", id: tenantId }, meta: { campos }, tenantId });
  revalidatePath(`/admin/clientes/${tenantId}`);
}

export async function savePersonAction(tenantId: string, input: PersonInput): Promise<Result> {
  const session = await requireSuperadmin();
  const parsed = personSchema.safeParse(input);
  if (typeof tenantId !== "string" || !tenantId || !parsed.success) {
    return { ok: false, error: parsed.error?.issues[0]?.message ?? "Dados inválidos." };
  }
  const result = await savePerson({ tenantId, data: parsed.data, source: "admin", actor: actorOf(session.user) });
  if (!result.ok) return { ok: false, error: result.problem === "unknown_role" ? "Uma das funções não existe mais. Recarregue a página." : "Pessoa não encontrada neste cliente." };
  if (!result.changed.length) return { ok: true, info: "Nada mudou." };
  await recordTeamChange(tenantId, result.changed);
  return { ok: true };
}

export async function saveRelationshipAction(tenantId: string, person: { id: string | null; userId: string | null }, input: RelationshipInput): Promise<Result> {
  const session = await requireSuperadmin();
  const parsed = relationshipSchema.safeParse(input);
  const target = personRefSchema.safeParse(person);
  if (typeof tenantId !== "string" || !tenantId || !target.success || !parsed.success) {
    return { ok: false, error: parsed.error?.issues[0]?.message ?? "Dados inválidos." };
  }
  const result = await saveRelationship({ tenantId, person: target.data, data: parsed.data, source: "admin", actor: actorOf(session.user) });
  if (!result.ok) return { ok: false, error: "Pessoa não encontrada neste cliente." };
  if (!result.changed.length) return { ok: true, info: "Nada mudou." };
  // O conteúdo fica no histórico da ficha; a auditoria leva só os nomes dos campos.
  await recordTeamChange(tenantId, result.changed);
  return { ok: true };
}

export async function removePersonAction(tenantId: string, id: string): Promise<Result> {
  const session = await requireSuperadmin();
  if (typeof tenantId !== "string" || !tenantId || typeof id !== "string" || !id) return { ok: false, error: "Dados inválidos." };
  const result = await removePerson({ tenantId, id, source: "admin", actor: actorOf(session.user) });
  if (!result.ok) return { ok: false, error: "Só dá para remover quem não tem login." };
  await recordTeamChange(tenantId, [`${result.name} removida da equipe`]);
  return { ok: true };
}

export async function savePartnersAction(tenantId: string, input: PartnersInput): Promise<Result> {
  const session = await requireSuperadmin();
  const parsed = partnersSchema.safeParse(input);
  if (typeof tenantId !== "string" || !tenantId || !parsed.success) return { ok: false, error: parsed.error?.issues[0]?.message ?? "Dados inválidos." };
  return saveClientContext(tenantId, "partners", PARTNER_FIELDS, parsed.data, actorOf(session.user));
}

export async function saveBrandAction(tenantId: string, input: BrandInput): Promise<Result> {
  const session = await requireSuperadmin();
  const parsed = brandSchema.safeParse(input);
  if (typeof tenantId !== "string" || !tenantId || !parsed.success) return { ok: false, error: parsed.error?.issues[0]?.message ?? "Dados inválidos." };
  return saveClientContext(tenantId, "media", BRAND_FIELDS, parsed.data, actorOf(session.user));
}

export async function saveInsightsAction(tenantId: string, section: InsightKey, input: Record<string, string>): Promise<Result> {
  const session = await requireSuperadmin();
  if (typeof tenantId !== "string" || !tenantId || !INSIGHT_KEYS.includes(section)) return { ok: false, error: "Dados inválidos." };
  const parsed = insightSchema(section).safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  return saveClientContext(tenantId, section, insightFields(section).map((field) => field.key), parsed.data as Record<string, string>, actorOf(session.user));
}

async function saveClientContext(tenantId: string, section: "partners" | "media" | InsightKey, fields: readonly ContextField[], data: Partial<Record<ContextField, string>>, actor: { id: string; label: string }): Promise<Result> {
  const changed = await saveContext({ tenantId, section, fields, data, actor });
  if (!changed.length) return { ok: true, info: "Nada mudou." };
  await recordAudit({ event: "admin.client_profile_changed", tenantId, target: { type: "Tenant", id: tenantId }, meta: { section, fields: changed } });
  revalidatePath(`/admin/clientes/${tenantId}`);
  return { ok: true };
}

export async function uploadMediaAction(tenantId: string, formData: FormData): Promise<Result> {
  const session = await requireSuperadmin();
  // Folga para os outros campos do formulário.
  if (payloadTooLarge(formData, MAX_MEDIA_BYTES + 4096)) return { ok: false, error: "Arquivo grande demais: o limite é 10 MB." };
  const kind = formData.get("kind");
  const file = formData.get("file");
  if (typeof tenantId !== "string" || !tenantId || !isMediaKind(kind) || !(file instanceof File) || !file.size) {
    return { ok: false, error: "Escolha o tipo e o arquivo." };
  }
  const title = String(formData.get("title") ?? "").trim().slice(0, 120) || file.name.replace(/\.[^.]+$/, "").slice(0, 120) || "Arquivo";
  const result = await addMedia({ tenantId, kind, title, bytes: Buffer.from(await file.arrayBuffer()), actorLabel: actorOf(session.user).label });
  if (!result.ok) return { ok: false, error: result.error };
  await recordAudit({ event: "admin.client_profile_changed", tenantId, target: { type: "Tenant", id: tenantId }, meta: { section: "media", added: title } });
  revalidatePath(`/admin/clientes/${tenantId}`);
  return { ok: true };
}

export async function removeMediaAction(tenantId: string, id: string): Promise<Result> {
  await requireSuperadmin();
  if (typeof tenantId !== "string" || !tenantId || typeof id !== "string" || !id) return { ok: false, error: "Dados inválidos." };
  const removed = await removeMedia(tenantId, id);
  if (!removed) return { ok: false, error: "Arquivo não encontrado." };
  await recordAudit({ event: "admin.client_profile_changed", tenantId, target: { type: "Tenant", id: tenantId }, meta: { section: "media", removed: removed.title } });
  revalidatePath(`/admin/clientes/${tenantId}`);
  return { ok: true };
}

export async function saveEventAction(tenantId: string, input: EventInput): Promise<Result> {
  const session = await requireSuperadmin();
  const parsed = eventSchema.safeParse(input);
  if (typeof tenantId !== "string" || !tenantId || !parsed.success) return { ok: false, error: parsed.error?.issues[0]?.message ?? "Dados inválidos." };
  if (!(await saveEvent({ tenantId, data: parsed.data, actor: actorOf(session.user) }))) return { ok: false, error: "Registro não encontrado." };
  await recordAudit({ event: "admin.client_profile_changed", tenantId, target: { type: "Tenant", id: tenantId }, meta: { section: "timeline", saved: parsed.data.title } });
  revalidatePath(`/admin/clientes/${tenantId}`);
  return { ok: true };
}

export async function removeEventAction(tenantId: string, id: string): Promise<Result> {
  await requireSuperadmin();
  if (typeof tenantId !== "string" || !tenantId || typeof id !== "string" || !id) return { ok: false, error: "Dados inválidos." };
  const title = await removeEvent(tenantId, id);
  if (!title) return { ok: false, error: "Registro não encontrado." };
  await recordAudit({ event: "admin.client_profile_changed", tenantId, target: { type: "Tenant", id: tenantId }, meta: { section: "timeline", removed: title } });
  revalidatePath(`/admin/clientes/${tenantId}`);
  return { ok: true };
}

export async function updatePersonPhotoAction(tenantId: string, person: { id: string | null; userId: string | null }, formData: FormData): Promise<Result> {
  const session = await requireSuperadmin();
  if (payloadTooLarge(formData, MAX_AVATAR_BYTES + 4096)) return { ok: false, error: "A foto ficou grande demais. Escolha outra imagem." };
  const target = personRefSchema.safeParse(person);
  const file = formData.get("photo");
  const bytes = file instanceof File ? Buffer.from(await file.arrayBuffer()) : null;
  const mime = bytes && sniffAvatar(bytes);
  if (typeof tenantId !== "string" || !tenantId || !target.success) return { ok: false, error: "Dados inválidos." };
  if (!bytes || !mime) return { ok: false, error: "Use uma imagem JPG, PNG ou WebP." };
  // Confere que a pessoa é deste cliente antes de guardar o arquivo.
  const owner = target.data.userId ?? target.data.id;
  if (!owner || !(await listPeople(tenantId)).some((item) => (item.userId ?? item.id) === owner)) return { ok: false, error: "Pessoa não encontrada neste cliente." };
  const stored = await storeAvatar(tenantId, owner, bytes, mime);
  if (!stored.ok) return { ok: false, error: "Não foi possível guardar a foto. Tente de novo." };
  return applyPhoto(tenantId, target.data, stored.url, actorOf(session.user));
}

export async function removePersonPhotoAction(tenantId: string, person: { id: string | null; userId: string | null }): Promise<Result> {
  const session = await requireSuperadmin();
  const target = personRefSchema.safeParse(person);
  if (typeof tenantId !== "string" || !tenantId || !target.success) return { ok: false, error: "Dados inválidos." };
  return applyPhoto(tenantId, target.data, null, actorOf(session.user));
}

async function applyPhoto(tenantId: string, person: { id: string | null; userId: string | null }, url: string | null, actor: { id: string; label: string }): Promise<Result> {
  const result = await setPersonPhoto({ tenantId, person, url, source: "admin", actor });
  if (!result) return { ok: false, error: "Pessoa não encontrada neste cliente." };
  await recordTeamChange(tenantId, [`${result.name} · Foto`]);
  return { ok: true, info: url ? "Foto atualizada." : "Foto removida." };
}

export async function saveOwnerAction(tenantId: string, ownerId: string): Promise<Result> {
  const session = await requireSuperadmin();
  if (typeof tenantId !== "string" || !tenantId || typeof ownerId !== "string") return { ok: false, error: "Dados inválidos." };
  const result = await saveOwner({ tenantId, ownerId: ownerId || null, actor: actorOf(session.user) });
  if (result === "unknown") return { ok: false, error: "Essa pessoa não está na equipe da Mavellium." };
  if (result === "unchanged") return { ok: true, info: "Nada mudou." };
  await recordAudit({ event: "admin.client_profile_changed", tenantId, target: { type: "Tenant", id: tenantId }, meta: { section: "owner" } });
  revalidatePath(`/admin/clientes/${tenantId}`);
  revalidatePath("/admin/clientes");
  return { ok: true };
}

async function recordPrice(tenantId: string, text: string): Promise<Result> {
  await recordAudit({ event: "admin.price_agreement_changed", tenantId, target: { type: "Tenant", id: tenantId, label: text } });
  revalidatePath(`/admin/clientes/${tenantId}`);
  revalidatePath("/admin/clientes");
  revalidatePath("/relatorios");
  return { ok: true };
}

/** `id`: o registro em edição; se a data mudou, ele dá lugar ao novo. */
export async function savePriceAction(tenantId: string, input: PriceInput, id: string | null): Promise<Result> {
  const session = await requireSuperadmin();
  const parsed = priceSchema.safeParse(input);
  if (typeof tenantId !== "string" || !tenantId || !parsed.success) return { ok: false, error: parsed.error?.issues[0]?.message ?? "Dados inválidos." };
  const existing = await listPrices(tenantId);
  const editing = id ? existing.find((entry) => entry.id === id) : null;
  if (id && !editing) return { ok: false, error: "Registro não encontrado." };
  if (existing.some((entry) => entry.startsOn === parsed.data.startsOn && entry.id !== id)) return { ok: false, error: "Já existe um valor nessa data. Edite aquele registro." };
  await savePrice(tenantId, parsed.data, actorOf(session.user).label);
  if (editing && editing.startsOn !== parsed.data.startsOn) await removePrice(tenantId, editing.id);
  return recordPrice(tenantId, priceText(parsed.data));
}

export async function removePriceAction(tenantId: string, id: string): Promise<Result> {
  await requireSuperadmin();
  if (typeof tenantId !== "string" || !tenantId || typeof id !== "string" || !id) return { ok: false, error: "Dados inválidos." };
  const removed = await removePrice(tenantId, id);
  if (!removed) return { ok: false, error: "Registro não encontrado." };
  return recordPrice(tenantId, `removido ${priceText(removed)}`);
}

function suppliersSaved(tenantId: string): Result {
  revalidatePath(`/admin/clientes/${tenantId}`);
  revalidatePath("/admin/clientes");
  revalidatePath("/admin/empresas");
  return { ok: true };
}

export async function saveSupplierAction(tenantId: string, input: LinkInput): Promise<Result> {
  const session = await requireSuperadmin();
  const parsed = linkSchema.safeParse(input);
  if (typeof tenantId !== "string" || !tenantId || !parsed.success) return { ok: false, error: parsed.error?.issues[0]?.message ?? "Dados inválidos." };
  if ((await saveLink({ tenantId, data: parsed.data, actorLabel: actorOf(session.user).label })) === null) return { ok: false, error: "Registro não encontrado." };
  return suppliersSaved(tenantId);
}

export async function removeSupplierAction(tenantId: string, id: string): Promise<Result> {
  await requireSuperadmin();
  if (typeof tenantId !== "string" || !tenantId || typeof id !== "string" || !id || !(await removeLink(tenantId, id))) return { ok: false, error: "Registro não encontrado." };
  return suppliersSaved(tenantId);
}
