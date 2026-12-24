import { optedOutLead } from "@/modules/contacts/opt-out";
import { recordMessageContext } from "@/modules/report-events/message-purpose";
import type { BroadcastCampaign, BroadcastRecipient, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { canonicalPhone } from "@/modules/whatsapp/blocklist";
import { isContactSuppressed } from "@/modules/whatsapp/contact-suppression";
import { MetaBroadcastRejected } from "@/modules/whatsapp/meta";
import { getOrCreateConversation } from "@/modules/crm/conversation";
import { setConversationChannel } from "@/modules/whatsapp/instances";
import { getBroadcastConnection } from "./connection";
import { broadcastPhoneVariants } from "@/modules/whatsapp/phone";
import { reconcileBroadcastReceipts } from "./receipts";
import { BLOCKED_SKIP_ERROR } from "./unblock";
import { recipientTemplate } from "@/modules/whatsapp/template";
import { canRepeatBroadcastAttempt } from "./retry-policy";
import { releaseHolidayReservation, reserveHolidayGreeting } from "./holiday-skip";
import type { HolidayClaim } from "./holiday-claims";

/** Bloqueio, pedido para parar ou supressão: o destinatário é pulado antes do claim. */
async function skipSuppressedRecipient(
  campaign: BroadcastCampaign,
  recipient: BroadcastRecipient,
  scope: Prisma.BroadcastRecipientWhereInput,
): Promise<boolean> {
  const [blocked, stopped] = await Promise.all([
    prisma.whatsappBlockedNumber.findUnique({
      where: {
        tenantId_phone: {
          tenantId: campaign.tenantId,
          phone: canonicalPhone(recipient.phone),
        },
      },
      select: { id: true },
    }),
    prisma.lead.findFirst({
      where: {
        tenantId: campaign.tenantId,
        isTest: false,
        phone: { in: broadcastPhoneVariants(recipient.phone) },
        ...optedOutLead,
      },
      select: { id: true },
    }),
  ]);
  if (blocked || stopped || await isContactSuppressed(prisma, campaign.tenantId, recipient.phone)) {
    await prisma.broadcastRecipient.updateMany({
      where: scope,
      data: {
        status: "skipped",
        error: blocked
          ? BLOCKED_SKIP_ERROR
          : "Contato pediu para não receber mensagens.",
      },
    });
    return true;
  }
  return false;
}

/** O mesmo caminho protegido atende o worker e o botão explícito de teste. */
export async function sendBroadcastRecipient(
  campaign: BroadcastCampaign,
  recipient: BroadcastRecipient,
  connection: NonNullable<Awaited<ReturnType<typeof getBroadcastConnection>>>,
) {
  const campaignStatus = recipient.isTest ? "draft" : "queued";
  const scope = {
    id: recipient.id,
    status: "pending",
    campaign: { tenantId: campaign.tenantId, status: campaignStatus },
  };
  if (await skipSuppressedRecipient(campaign, recipient, scope)) return false;
  const template = recipientTemplate(campaign, recipient);
  // Mensagem com mídia sem arquivo nunca chega à Meta: recusa antes do claim.
  if (template.mediaFormat && !recipient.mediaUrl) {
    await prisma.broadcastRecipient.updateMany({
      where: scope,
      data: {
        status: "failed",
        error: "Falta o arquivo do topo da mensagem. Nenhuma mensagem foi enviada.",
      },
    });
    return false;
  }
  const claim = await prisma.broadcastRecipient.updateMany({
    where: scope,
    data: { status: "sending", attemptedAt: new Date() },
  });
  if (!claim.count) return false;
  let requestStarted = false;
  let holidayClaim: HolidayClaim | "skipped" | null = null;
  try {
    const { lead, conversation } = await getOrCreateConversation(
      campaign.tenantId,
      recipient.phone,
      recipient.name ?? undefined,
      recipient.isTest ? undefined : { originChannel: "broadcast" },
    );
    // Contato novo, vindo só do Disparo: a conversa é da Meta desde já, senão
    // uma resposta manual antes de ele escrever sairia pelo QR — primeiro
    // contato. Quem já fala por outro número continua nele: o template não
    // abre a janela da Meta, e a conversa só muda quando o contato responder.
    await setConversationChannel(campaign.tenantId, conversation, "meta", { onlyIfUnset: true, instanceId: connection.instanceId });
    const current = await prisma.broadcastCampaign.findFirst({
      where: { id: campaign.id, tenantId: campaign.tenantId },
      select: { status: true },
    });
    const fresh = await getBroadcastConnection(campaign.tenantId, campaign.phoneNumberId);
    if (
      current?.status !== campaignStatus ||
      !fresh ||
      fresh.phoneNumberId !== connection.phoneNumberId
    ) {
      await prisma.broadcastRecipient.updateMany({
        where: { id: recipient.id, status: "sending" },
        data: {
          status:
            current?.status === "cancelled" || recipient.isTest
              ? "cancelled"
              : "pending",
          attemptedAt: null,
        },
      });
      return false;
    }
    await prisma.broadcastRecipient.update({
      where: { id: recipient.id },
      data: { conversationId: conversation.id, leadStatusAtSend: lead.status },
    });
    if (campaign.retryOfCampaignId) {
      // Um recibo de sucesso ou uma resposta pode chegar entre a confirmação e a fila.
      const original = recipient.retryOfRecipientId && await prisma.broadcastRecipient.findFirst({
        where: {
          id: recipient.retryOfRecipientId,
          campaignId: campaign.retryOfCampaignId,
          phone: recipient.phone,
          campaign: { tenantId: campaign.tenantId, phoneNumberId: campaign.phoneNumberId },
        },
      });
      const lateReceipt = original && original.whatsappMessageId && await prisma.broadcastReceipt.findFirst({
        where: {
          tenantId: campaign.tenantId,
          phoneNumberId: campaign.phoneNumberId,
          messageId: original.whatsappMessageId,
          recipientPhone: { in: broadcastPhoneVariants(recipient.phone) },
          status: { in: ["delivered", "read"] },
        },
        select: { id: true },
      });
      if (!original || !canRepeatBroadcastAttempt(original) || lateReceipt) {
        await prisma.broadcastRecipient.updateMany({
          where: { id: recipient.id, status: "sending" },
          data: { status: "skipped", error: "O resultado do envio original mudou após a confirmação." },
        });
        return false;
      }
    }
    holidayClaim = await reserveHolidayGreeting(campaign, recipient);
    if (holidayClaim === "skipped") return false;
    requestStarted = true;
    const messageId = await fresh.provider.sendBroadcastTemplate(
      recipient.phone,
      template,
      recipient.parameters as string[],
      recipient.mediaUrl
        ? { link: recipient.mediaUrl, filename: recipient.mediaFilename }
        : null,
    );
    // SEG-08: o autor do Disparo é quem confirmou a campanha. Conferido na conta:
    // usuário removido depois da confirmação não quebra o envio, só fica sem nome.
    const author = campaign.confirmedBy
      ? await prisma.user.findFirst({ where: { id: campaign.confirmedBy, tenantId: campaign.tenantId }, select: { id: true } })
      : null;
    const saved = await prisma.$transaction([
      prisma.broadcastRecipient.update({
        where: { id: recipient.id },
        data: {
          status: "sent",
          sentAt: new Date(),
          whatsappMessageId: messageId,
        },
      }),
      prisma.message.create({
        data: {
          conversationId: conversation.id,
          role: "assistant",
          sentBy: "human",
          sentVia: "broadcast",
          ...(author ? { sentByUserId: author.id } : {}),
          content: recipient.content,
          whatsappMessageId: messageId,
        },
      }),
    ]);
    await recordMessageContext(campaign.tenantId, saved?.[1]?.id, "contact_campaign");
    await reconcileBroadcastReceipts(campaign.tenantId, messageId).catch(
      () => {},
    );
    return true;
  } catch (error) {
    const rejected = error instanceof MetaBroadcastRejected;
    await releaseHolidayReservation(holidayClaim, !requestStarted || rejected);
    await prisma.broadcastRecipient.updateMany({
      where: { id: recipient.id, status: "sending" },
      data: {
        status: !requestStarted || rejected ? "failed" : "unknown",
        error: rejected
          ? error.message
          : requestStarted
            ? "Resultado incerto. Confira o WhatsApp antes de enviar novamente."
            : "Falha ao preparar a conversa. Nenhuma mensagem foi enviada.",
      },
    });
    return false;
  }
}
