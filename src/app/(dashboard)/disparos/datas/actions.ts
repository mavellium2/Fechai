"use server";

import { revalidatePath } from "next/cache";
import { logProtectedFailure } from "@/lib/protected-log";
import { requireBroadcastAccess, requireBroadcastActor } from "@/modules/broadcasts/access";
import { getBroadcastConnection } from "@/modules/broadcasts/connection";
import { holidayCampaigns, holidayPreview, MAX_HOLIDAY_CONTACTS, scheduleHoliday } from "@/modules/broadcasts/holiday-greetings";
import { cleanSignature, findHoliday, resolveHolidaySend, SIGNATURE_LIMIT } from "@/modules/broadcasts/holidays";
import { MetaTemplateRejected } from "@/modules/whatsapp/meta";
import { cancelBroadcast } from "../actions";

/** Quem vai receber, para a pessoa revisar antes de ativar. */
export async function loadHolidayContacts() {
  const tenantId = await requireBroadcastAccess();
  try {
    return { ok: true as const, ...(await holidayPreview(tenantId)) };
  } catch (error) {
    logProtectedFailure("[datas] falha ao montar a lista de contatos");
    return {
      ok: false as const,
      error: error instanceof Error && error.message.startsWith("Esta conta") ? error.message : "Não foi possível carregar os contatos. Tente de novo.",
    };
  }
}

export async function activateHoliday(input: { key: string; signature: string; phones: string[]; consent: boolean; sendDay?: number; sendTime?: string }) {
  const { tenantId, userId, label } = await requireBroadcastActor();
  const holiday = findHoliday(input?.key);
  if (!holiday) return { ok: false, error: "Data não encontrada." };
  if (input.consent !== true)
    return { ok: false, error: "Confirme que os contatos autorizaram o recebimento das mensagens." };
  const signature = cleanSignature(input.signature);
  if (!signature || signature.length > SIGNATURE_LIMIT)
    return { ok: false, error: `Escreva a assinatura, com até ${SIGNATURE_LIMIT} caracteres.` };
  const { phones } = input;
  if (!Array.isArray(phones) || phones.length > MAX_HOLIDAY_CONTACTS || phones.some((p) => typeof p !== "string"))
    return { ok: false, error: "Lista de contatos inválida." };
  const when = resolveHolidaySend(holiday, { day: input.sendDay, time: input.sendTime });
  if (!when.ok) return when;
  const connection = await getBroadcastConnection(tenantId);
  if (!connection) return { ok: false, error: "Conecte a API oficial da Meta em Integrações." };
  try {
    const result = await scheduleHoliday({ tenantId, userId, label, tenantConnection: connection, holiday, signature, phones, sendDay: input.sendDay, sendTime: input.sendTime });
    if (!result.ok) return result;
    revalidatePath("/disparos");
    revalidatePath("/disparos/datas");
    return { ok: true, info: `Mensagem de ${holiday.label} agendada para ${result.contacts} ${result.contacts === 1 ? "contato" : "contatos"}.` };
  } catch (error) {
    if (error instanceof MetaTemplateRejected) return { ok: false, error: error.message };
    logProtectedFailure("[datas] falha ao ativar a data");
    return { ok: false, error: "Não foi possível ativar agora. Atualize a página e confira se já ficou ativa antes de tentar de novo." };
  }
}

export async function deactivateHoliday(key: string) {
  const tenantId = await requireBroadcastAccess();
  const holiday = findHoliday(key);
  if (!holiday) return { ok: false, error: "Data não encontrada." };
  const { active } = await holidayCampaigns(tenantId, holiday);
  for (const campaign of active) {
    if (campaign.status !== "completed") await cancelBroadcast(campaign.id);
  }
  revalidatePath("/disparos/datas");
  return { ok: true, info: `Mensagem de ${holiday.label} desativada. Quem ainda não recebeu não vai receber.` };
}
