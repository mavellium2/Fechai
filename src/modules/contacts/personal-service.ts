import { prisma } from "@/lib/prisma";
import { editContactProfile, readContactProfileForm, type ContactProfileResult } from "@/modules/crm/contact-profile";
import { recordCrmTrail } from "@/modules/crm/trail";
import { leadWhereForUnits, type UnitScopeIds } from "@/modules/units/units";
import { ADDRESS_KEYS, addressLine, effectiveAddress, sameAddress, type Address } from "./address";
import { loadSaidAddress } from "./said-address";
import { PERSONAL_KEYS, readPersonalForm, type PersonalData } from "./personal";

/**
 * Salva o formulário "Informações" do contato. Nome e variáveis passam por
 * `editContactProfile` (único caminho, com as travas); o resto grava no lead.
 */
export async function saveContactInfo(input: { tenantId: string; leadId: string; scope: UnitScopeIds | null | undefined; form: FormData; actorUserId?: string }) {
  const { tenantId, leadId, scope, form, actorUserId } = input;
  const personal = readPersonalForm(form);
  if ("error" in personal) return { status: "invalid" as const, error: personal.error };
  form.set("name", personal.name);
  const profile = readContactProfileForm(form);
  if ("error" in profile) return { status: "invalid" as const, error: profile.error };

  // O endereço é um só: se a equipe mudou o que estava na tela, ele passa a
  // valer também como {{endereco}} do agente e trava contra a conversa.
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, tenantId, isTest: false, ...(scope && leadWhereForUnits(scope)) },
    select: { addressEditedAt: true, ...ADDRESS_SELECT },
  });
  if (!lead) return { status: "unavailable" as const };
  const shown = effectiveAddress(lead, await loadSaidAddress(tenantId, leadId));
  const typed = Object.fromEntries(ADDRESS_KEYS.map((key) => [key, personal.data[key]])) as Address;
  const addressChanged = !sameAddress(shown, typed);
  if (addressChanged) profile.variables.endereco = addressLine(typed);

  // Confere conta e unidades antes de qualquer escrita.
  const result: ContactProfileResult = await editContactProfile({ tenantId, leadId, profile, via: "contatos", actorUserId, contactScope: scope });
  if (result.status !== "ok") return { status: "unavailable" as const };
  const changed = await savePersonalData(tenantId, leadId, personal.data, addressChanged);
  // Só o fato: data de nascimento e endereço nunca vão para a trilha.
  if (changed && actorUserId) {
    await recordCrmTrail({ tenantId, leadId, event: "crm.contact_edited", actor: { kind: "user", userId: actorUserId }, meta: { info: true, via: "contatos" } });
  }
  return { status: "ok" as const, changed: changed || result.fields.length > 0 };
}

const ADDRESS_SELECT = Object.fromEntries(ADDRESS_KEYS.map((key) => [key, true])) as Record<(typeof ADDRESS_KEYS)[number], true>;

/** Grava o que mudou. Quem chama já conferiu que o contato é da conta e das unidades da pessoa. */
export async function savePersonalData(tenantId: string, leadId: string, data: PersonalData, addressEdited: boolean) {
  const current = await prisma.lead.findFirst({
    where: { id: leadId, tenantId },
    select: Object.fromEntries(PERSONAL_KEYS.map((key) => [key, true])) as Record<(typeof PERSONAL_KEYS)[number], true>,
  });
  if (!current) return false;
  if (!addressEdited && PERSONAL_KEYS.every((key) => (current[key] ?? null) === data[key])) return false;
  await prisma.lead.update({ where: { id: leadId, tenantId }, data: { ...data, ...(addressEdited ? { addressEditedAt: new Date() } : {}) } });
  return true;
}
