"use server";

import { prisma } from "@/lib/prisma";
import { requireBroadcastAccess } from "@/modules/broadcasts/access";
import { getBroadcastSummary, listBroadcastPage, type BroadcastFilter } from "@/modules/broadcasts/queries";
import { type BroadcastTemplate } from "@/modules/whatsapp/template";
import { broadcastPhoneVariants } from "@/modules/whatsapp/phone";
import { recentlyContacted } from "@/modules/broadcasts/recent";
import { broadcastCsv } from "@/modules/broadcasts/csv";
import { canReviewBroadcastRetry, loadBroadcastRetry } from "@/modules/broadcasts/retry";
import { parseCampaignMedia } from "@/modules/whatsapp/template-media";

export async function getBroadcastCampaign(id: string) {
  const tenantId = await requireBroadcastAccess();
  const [summary, rows] = await Promise.all([
    getBroadcastSummary(tenantId, id),
    getBroadcastDetails(id),
  ]);
  if (!summary) return null;
  const conversationIds = rows.flatMap((r) => r.conversationId ? [r.conversationId] : []);
  const aliases = [...new Set(rows.flatMap((r) => broadcastPhoneVariants(r.phone)))];
  const [conversations, retry] = await Promise.all([
    prisma.conversation.findMany({
      where: {
        tenantId, isTest: false, lead: { tenantId },
        OR: [{ id: { in: conversationIds } }, { lead: { phone: { in: aliases } } }],
      },
      select: { id: true, lead: { select: { phone: true } } },
    }),
    canReviewBroadcastRetry(summary) && (summary.failed > 0 || summary.deliveryFailed > 0)
      ? loadBroadcastRetry(prisma, tenantId, id)
      : null,
  ]);
  const byId = new Set(conversations.map((c) => c.id));
  const byPhone = new Map(conversations.map((c) => [c.lead.phone, c.id]));
  return {
    summary,
    rows: rows.map((r) => ({
      ...r,
      conversationId: r.conversationId && byId.has(r.conversationId)
        ? r.conversationId
        : broadcastPhoneVariants(r.phone).map((phone) => byPhone.get(phone)).find(Boolean) ?? null,
    })),
    retry: retry?.recipients.length
      ? { ids: retry.recipients.map((r) => r.id), token: retry.token, recentCount: retry.recentCount }
      : null,
  };
}

export async function refreshBroadcasts(filter: BroadcastFilter = {}) {
  return listBroadcastPage(await requireBroadcastAccess(), filter);
}

export async function getBroadcastDetails(id: string) {
  const tenantId = await requireBroadcastAccess();
  return prisma.broadcastRecipient.findMany({
    where: { campaignId: id, campaign: { tenantId } },
    orderBy: { row: "asc" },
    take: 1010,
    select: {
      id: true,
      conversationId: true,
      row: true,
      phone: true,
      name: true,
      content: true,
      status: true,
      error: true,
      isTest: true,
      variant: true,
      deliveryStatus: true,
      deliveryError: true,
      sentAt: true,
      deliveredAt: true,
      readAt: true,
      repliedAt: true,
      qualifiedAt: true,
      appointmentId: true,
    },
  });
}

export async function getBroadcastReview(id: string) {
  const tenantId = await requireBroadcastAccess();
  const campaign = await prisma.broadcastCampaign.findFirst({
    where: { id, tenantId, status: "draft" },
    include: {
      recipients: { where: { isTest: false }, orderBy: { row: "asc" } },
    },
  });
  if (!campaign) return null;
  return {
    id: campaign.id,
    name: campaign.name,
    template: campaign.template as BroadcastTemplate,
    namelessTemplate: (campaign.namelessTemplate as BroadcastTemplate | null) ?? null,
    media: parseCampaignMedia(campaign.media),
    skippedNameless: 0,
    duplicates: 0,
    recentPhones: await recentlyContacted(
      tenantId,
      campaign.recipients.map((r) => r.phone),
      id,
    ),
    recipients: campaign.recipients.map((r) => ({
      row: r.row,
      phone: r.phone,
      name: r.name,
      parameters: r.parameters as string[],
      content: r.content,
      variant: r.variant === "nameless" ? ("nameless" as const) : ("main" as const),
      mediaUrl: r.mediaUrl,
      mediaFilename: r.mediaFilename,
    })),
  };
}

export async function exportBroadcast(id: string) {
  // getBroadcastDetails também valida o tenant; guarda explícito para esta action pública.
  const tenantId = await requireBroadcastAccess();
  const campaign = await prisma.broadcastCampaign.findFirst({
    where: { id, tenantId },
    select: { confirmedAt: true, confirmedByLabel: true, consentVersion: true },
  });
  if (!campaign) throw new Error("Disparo não encontrado.");
  const rows = await getBroadcastDetails(id);
  const iso = (date: Date | null) => date?.toISOString() ?? "";
  return Buffer.from(
    broadcastCsv([
      [
        "linha",
        "telefone",
        "nome",
        "teste",
        "envio",
        "entrega",
        "erro",
        "aceito_em",
        "entregue_em",
        "lido_em",
        "respondeu_em",
        "oportunidade_em",
        "agendamento",
        "confirmado_por",
        "confirmado_em",
        "consentimento",
      ],
      ...rows.map((r) => [
        r.row,
        r.phone,
        r.name,
        r.isTest ? "sim" : "não",
        r.status,
        r.deliveryStatus,
        r.deliveryError ?? r.error,
        iso(r.sentAt),
        iso(r.deliveredAt),
        iso(r.readAt),
        iso(r.repliedAt),
        iso(r.qualifiedAt),
        r.appointmentId,
        campaign.confirmedByLabel,
        iso(campaign.confirmedAt),
        campaign.consentVersion,
      ]),
    ]),
  ).toString("base64");
}
