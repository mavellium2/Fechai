import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { MetaDeliveryReceipt } from "@/modules/whatsapp/meta-events";
import { broadcastPhoneVariants } from "@/modules/whatsapp/phone";
import { logProtectedFailure } from "@/lib/protected-log";
import { settleRecipientCost } from "./cost";

/** Inbox durável: o callback pode chegar antes de o worker gravar o wamid. */
export async function receiveBroadcastReceipt(
  tenantId: string,
  receipt: MetaDeliveryReceipt,
) {
  const candidate = await prisma.broadcastRecipient.findFirst({
    where: {
      campaign: { tenantId, phoneNumberId: receipt.phoneNumberId },
      phone: { in: broadcastPhoneVariants(receipt.recipientPhone) },
      OR: [{ whatsappMessageId: receipt.messageId }, { status: "sending" }],
    },
    select: { id: true },
  });
  if (!candidate) return;
  await prisma.broadcastReceipt.createMany({
    data: [{ tenantId, ...receipt }],
    skipDuplicates: true,
  });
  await reconcileBroadcastReceipts(tenantId, receipt.messageId);
}

export async function reconcileBroadcastReceipts(
  tenantId: string,
  messageId: string,
) {
  const receipts = await prisma.broadcastReceipt.findMany({
    where: { tenantId, messageId },
    orderBy: { occurredAt: "asc" },
  });
  for (const r of receipts) {
    const where = {
      whatsappMessageId: messageId,
      phone: { in: broadcastPhoneVariants(r.recipientPhone) },
      campaign: { tenantId, phoneNumberId: r.phoneNumberId },
    };
    const matched = await prisma.broadcastRecipient.count({ where });
    if (!matched) {
      // Um envio sem wamid confirmado continua ambíguo; não inferir pelo telefone.
      if (Date.now() - r.receivedAt.getTime() > 10 * 60_000)
        await prisma.broadcastReceipt.update({
          where: { tenantId, id: r.id },
          data: { appliedAt: new Date() },
        });
      continue;
    }
    // Atualizações condicionais são monotônicas mesmo com callbacks concorrentes/fora de ordem.
    // A cobrança vem em qualquer um dos avisos; nunca é apagada por um aviso sem ela.
    if (r.pricingCategory || r.pricingType)
      await prisma.broadcastRecipient.updateMany({
        where,
        data: {
          ...(r.pricingCategory ? { pricingCategory: r.pricingCategory } : {}),
          ...(r.pricingType ? { pricingType: r.pricingType } : {}),
        },
      });
    if (r.status === "read")
      await prisma.broadcastRecipient.updateMany({
        where: { ...where, readAt: null },
        data: {
          deliveryStatus: "read",
          readAt: r.occurredAt,
          deliveryError: null,
        },
      });
    if (r.status === "delivered") {
      await prisma.broadcastRecipient.updateMany({
        where: { ...where, deliveredAt: null },
        data: { deliveredAt: r.occurredAt },
      });
      await prisma.broadcastRecipient.updateMany({
        where: { ...where, readAt: null },
        data: { deliveryStatus: "delivered", deliveryError: null },
      });
    }
    if (r.status === "failed")
      await prisma.broadcastRecipient.updateMany({
        where: { ...where, readAt: null, deliveredAt: null },
        data: {
          deliveryStatus: "failed",
          deliveryFailedAt: r.occurredAt,
          deliveryError: r.error,
        },
      });
    if (r.status === "sent")
      await prisma.broadcastRecipient.updateMany({
        where: { ...where, deliveryStatus: null },
        data: { deliveryStatus: "sent" },
      });
    await settleMatchedCosts(tenantId, where);
    await prisma.broadcastReceipt.update({
      where: { tenantId, id: r.id },
      data: { appliedAt: new Date() },
    });
  }
}

/**
 * Grava o custo das mensagens do aviso, em qualquer ordem de chegada. Falha aqui
 * nunca impede o registro da entrega: o script de recálculo resolve depois.
 */
async function settleMatchedCosts(
  tenantId: string,
  where: Prisma.BroadcastRecipientWhereInput,
) {
  try {
    const rows = await prisma.broadcastRecipient.findMany({
      where: { ...where, costMicros: null },
      select: { id: true },
    });
    for (const row of rows) await settleRecipientCost(tenantId, row.id);
  } catch {
    logProtectedFailure("[disparos] custo não calculado no recibo de entrega");
  }
}
