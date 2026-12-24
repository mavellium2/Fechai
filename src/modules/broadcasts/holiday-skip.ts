/**
 * Disparo final de Ano Novo: uma vez por pessoa, somando todos os caminhos.
 * Logo antes do envio, reserva a frase da pessoa; quem já recebeu (pela
 * resposta do agente ou por outro envio) é pulado. Só vale para campanhas de
 * Ano Novo — o id previsível vem de `holidayCampaignPrefix`.
 */
import type { BroadcastCampaign, BroadcastRecipient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { canonicalPhone } from "@/modules/whatsapp/blocklist";
import { broadcastPhoneVariants } from "@/modules/whatsapp/phone";
import { claimHolidayGreeting, releaseHolidayGreeting, type HolidayClaim } from "./holiday-claims";
import { findHoliday, holidayCampaignPrefix } from "./holidays";

export const HOLIDAY_ALREADY_GREETED_ERROR =
  "Já recebeu a mensagem de Ano Novo por outro caminho.";


/** Ano da data quando a campanha é de Ano Novo desta conta; senão null. */
export function newYearCampaignYear(campaign: Pick<BroadcastCampaign, "id" | "tenantId">): number | null {
  const holiday = findHoliday("ano-novo");
  const match = /^data-ano-novo-(\d{4})-/.exec(campaign.id);
  if (!holiday || !match) return null;
  const year = Number(match[1]);
  return campaign.id.startsWith(holidayCampaignPrefix(campaign.tenantId, holiday, year)) ? year : null;
}

export async function reserveHolidayGreeting(
  campaign: Pick<BroadcastCampaign, "id" | "tenantId">,
  recipient: Pick<BroadcastRecipient, "id" | "phone" | "isTest">,
): Promise<HolidayClaim | "skipped" | null> {
  const year = newYearCampaignYear(campaign);
  if (year === null || recipient.isTest) return null;
  const lead = await prisma.lead.findFirst({
    where: {
      tenantId: campaign.tenantId,
      isTest: false,
      phone: { in: broadcastPhoneVariants(canonicalPhone(recipient.phone)) },
      conversation: { isNot: null },
    },
    select: { id: true, conversation: { select: { id: true } } },
  });
  // Sem lead ou conversa não há onde registrar: envia normalmente.
  const conversation = lead?.conversation;
  if (!lead || !conversation) return null;
  const claim: HolidayClaim = {
    tenantId: campaign.tenantId,
    conversationId: conversation.id,
    leadId: lead.id,
    holidayKey: "ano-novo",
    year,
    via: "broadcast",
  };
  if (await claimHolidayGreeting(claim)) return claim;
  await prisma.broadcastRecipient.updateMany({
    where: { id: recipient.id, status: "sending" },
    data: { status: "skipped", error: HOLIDAY_ALREADY_GREETED_ERROR },
  });
  return "skipped";
}

/** Quem já recebeu vira "skipped" aqui. Falha definitiva libera a reserva; resultado incerto (`unknown`) a mantém. */
export async function releaseHolidayReservation(
  claim: HolidayClaim | "skipped" | null,
  definitive: boolean,
): Promise<void> {
  if (!claim || claim === "skipped" || !definitive) return;
  try {
    await releaseHolidayGreeting(claim);
  } catch {
    // A reserva ficará: no pior caso a pessoa deixa de receber, nunca recebe duas vezes.
  }
}
