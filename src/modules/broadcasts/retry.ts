import { optedOutLead } from "@/modules/contacts/opt-out";
import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { canonicalPhone } from "@/modules/whatsapp/blocklist";
import { blockedCanonicalPhones } from "@/modules/whatsapp/contact-suppression";
import { broadcastPhoneVariants } from "@/modules/whatsapp/phone";
import { canRepeatBroadcastAttempt } from "./retry-policy";
import { recentlyContacted } from "./recent";

export function canReviewBroadcastRetry(campaign: { status: string; confirmedAt: Date | string | null }) {
  return Boolean(campaign.confirmedAt) && ["completed", "cancelled"].includes(campaign.status);
}

/** A mesma seleção no painel e na confirmação; a confirmação nunca aceita telefones do cliente. */
export async function loadBroadcastRetry(db: Prisma.TransactionClient, tenantId: string, campaignId: string) {
  const attempts = await db.broadcastRecipient.findMany({
    where: {
      campaignId,
      campaign: { tenantId, confirmedAt: { not: null }, status: { in: ["completed", "cancelled"] } },
      isTest: false,
      retryRecipient: null,
      OR: [{ status: "failed" }, { status: "sent", deliveryStatus: "failed" }],
    },
    orderBy: { id: "asc" },
  });
  const failed = attempts.filter((r) => canRepeatBroadcastAttempt(r));
  if (!failed.length) return { recipients: [], token: "", recentCount: 0 };

  const [blockedPhones, stopped] = await Promise.all([
    blockedCanonicalPhones(db, tenantId, failed.map((r) => r.phone)),
    db.lead.findMany({
      where: { tenantId, isTest: false, phone: { in: [...new Set(failed.flatMap((r) => broadcastPhoneVariants(r.phone)))] }, ...optedOutLead },
      select: { phone: true },
    }),
  ]);
  const stoppedPhones = new Set(stopped.flatMap((r) => broadcastPhoneVariants(r.phone)));
  const recipients = failed.filter((r) => !blockedPhones.has(canonicalPhone(r.phone)) && !stoppedPhones.has(r.phone));
  const recent = recipients.length ? await recentlyContacted(tenantId, recipients.map((r) => r.phone), campaignId, db) : [];
  const token = createHash("sha256")
    .update(JSON.stringify([recipients.map((r) => [r.id, r.status, r.error, r.deliveryError, r.deliveryFailedAt]), recent]))
    .digest("hex");
  return { recipients, token, recentCount: recent.length };
}
