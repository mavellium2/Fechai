"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireBroadcastActor, requireBroadcastAccess } from "@/modules/broadcasts/access";
import { getBroadcastConnection } from "@/modules/broadcasts/connection";
import { campaignTemplates, templatesStillApproved } from "@/modules/whatsapp/template";
import { parseBroadcastSchedule, nextBroadcastTime, type ScheduleInput } from "@/modules/broadcasts/schedule";
import { normalizeBroadcastPhone } from "@/modules/whatsapp/phone";
import { sendBroadcastRecipient } from "@/modules/broadcasts/send";
import { recentlyContacted } from "@/modules/broadcasts/recent";
import { canReviewBroadcastRetry, loadBroadcastRetry } from "@/modules/broadcasts/retry";

export async function startBroadcast(
  id: string,
  consent: boolean,
  input: ScheduleInput = {},
  acknowledgeRecent = false,
  /** Nome editado na última etapa; vazio mantém o do rascunho. */
  rename?: string,
) {
  const { tenantId, userId, label } = await requireBroadcastActor();
  if (consent !== true)
    return {
      ok: false,
      error:
        "Confirme que os contatos autorizaram o recebimento das mensagens.",
    };
  const campaign = await prisma.broadcastCampaign.findFirst({
    where: { id, tenantId },
  });
  if (!campaign) return { ok: false, error: "Disparo não encontrado." };
  if (campaign.status === "cancelled")
    return {
      ok: false,
      error: "Este disparo foi cancelado. Prepare um novo disparo.",
    };
  if (campaign.status !== "draft") return { ok: true }; // confirmação repetida nunca reabre a fila
  const connection = await getBroadcastConnection(tenantId, campaign.phoneNumberId);
  if (!connection || connection.phoneNumberId !== campaign.phoneNumberId)
    return {
      ok: false,
      error: "A conexão Meta mudou. Prepare um novo disparo.",
    };
  try {
    const approved = await connection.provider.listBroadcastTemplates({ media: true });
    if (!templatesStillApproved(campaignTemplates(campaign), approved))
      return {
        ok: false,
        error:
          "O template mudou ou não está mais aprovado. Prepare um novo disparo.",
      };
  } catch {
    return {
      ok: false,
      error: "Não foi possível validar o template na Meta. Tente novamente.",
    };
  }
  let schedule;
  try {
    schedule = parseBroadcastSchedule(input);
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Agenda inválida.",
    };
  }
  const recipients = await prisma.broadcastRecipient.findMany({
    where: { campaignId: id, isTest: false },
    select: { phone: true },
  });
  const recentPhones = await recentlyContacted(
    tenantId,
    recipients.map((r) => r.phone),
    id,
  );
  if (recentPhones.length && acknowledgeRecent !== true)
    return {
      ok: false,
      error: `${recentPhones.length} contatos têm envios nos últimos 7 dias. Confirme o aviso antes de continuar.`,
      recentPhones,
    };
  const started = await prisma.broadcastCampaign.updateMany({
    where: { id, tenantId, status: "draft" },
    data: {
      ...(typeof rename === "string" && rename.trim() && rename.trim().length <= 100
        ? { name: rename.trim() }
        : {}),
      status: "queued",
      confirmedAt: new Date(),
      confirmedBy: userId,
      confirmedByLabel: label,
      consentVersion: "whatsapp-opt-in-v1",
      ...schedule,
      nextAttemptAt: nextBroadcastTime(schedule),
    },
  });
  if (!started.count) {
    const current = await prisma.broadcastCampaign.findFirst({
      where: { id, tenantId, status: { in: ["queued", "completed"] } },
      select: { id: true },
    });
    if (!current)
      return {
        ok: false,
        error: "O disparo foi cancelado durante a confirmação.",
      };
  }
  revalidatePath("/disparos");
  return {
    ok: true,
    info: "Disparo confirmado. Os envios seguem em segundo plano, dentro do horário escolhido.",
  };
}

/**
 * O disparo é desta conta? Cancelar, pausar e descartar continuam idempotentes
 * (repetir o clique não é erro), mas id de outra conta é "não encontrado",
 * nunca um "pronto" que não fez nada (SEG-02).
 */
async function ownsCampaign(tenantId: string, id: string): Promise<boolean> {
  const row = await prisma.broadcastCampaign.findFirst({ where: { id, tenantId }, select: { id: true } });
  return row !== null;
}

const CAMPAIGN_NOT_FOUND = { ok: false as const, error: "Disparo não encontrado." };

export async function cancelBroadcast(id: string) {
  const tenantId = await requireBroadcastAccess();
  if (!(await ownsCampaign(tenantId, id))) return CAMPAIGN_NOT_FOUND;
  await prisma.$transaction(async (tx) => {
    await tx.broadcastCampaign.updateMany({
      where: { id, tenantId, status: { in: ["draft", "queued", "paused"] } },
      data: { status: "cancelled", finishedAt: new Date() },
    });
    await tx.broadcastRecipient.updateMany({
      where: {
        campaignId: id,
        campaign: { tenantId, status: "cancelled" },
        status: "pending",
      },
      data: { status: "cancelled" },
    });
  });
  revalidatePath("/disparos");
  return {
    ok: true,
    info: "Disparo cancelado. Quem ainda não tinha recebido não vai receber.",
  };
}

/**
 * Descarta um rascunho. Sem teste enviado, apaga; com teste, cancela — o teste
 * foi uma mensagem real e continua no histórico (atribuição de resposta).
 */
export async function discardBroadcastDraft(id: string) {
  const tenantId = await requireBroadcastAccess();
  if (!(await ownsCampaign(tenantId, id))) return CAMPAIGN_NOT_FOUND;
  const tests = await prisma.broadcastRecipient.count({
    where: { campaignId: id, isTest: true, campaign: { tenantId } },
  });
  if (tests)
    await prisma.broadcastCampaign.updateMany({
      where: { id, tenantId, status: "draft" },
      data: { status: "cancelled", finishedAt: new Date() },
    });
  else
    await prisma.broadcastCampaign.deleteMany({
      where: { id, tenantId, status: "draft" },
    });
  revalidatePath("/disparos");
  return { ok: true, info: "Rascunho descartado." };
}

export async function confirmBroadcastRetry(id: string, token: string, consent: boolean, reviewed: boolean) {
  const { tenantId, userId, label } = await requireBroadcastActor();
  const invalid = (error: string) => ({ ok: false as const, code: "validation" as const, error });
  const changed = () => invalid("A lista de falhas mudou. Atualize a revisão antes de confirmar.");
  if (typeof id !== "string" || !id || id.length > 64) return invalid("Disparo não encontrado.");
  if (consent !== true || reviewed !== true)
    return invalid("Confirme a revisão das falhas e a autorização dos contatos.");
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) return changed();

  const source = await prisma.broadcastCampaign.findFirst({ where: { id, tenantId } });
  if (!source || !canReviewBroadcastRetry(source))
    return invalid("O reenvio só está disponível para disparos já encerrados.");
  const connection = await getBroadcastConnection(tenantId, source.phoneNumberId);
  if (!connection || connection.phoneNumberId !== source.phoneNumberId)
    return invalid("Reconecte o mesmo número da Meta usado no disparo original.");
  try {
    const approved = await connection.provider.listBroadcastTemplates({ media: true });
    if (!templatesStillApproved(campaignTemplates(source), approved))
      return invalid("O modelo original mudou ou não está aprovado. Prepare um novo disparo com um modelo aprovado.");
  } catch {
    return { ok: false as const, error: "Não foi possível conferir os modelos na Meta. Tente novamente em alguns instantes." };
  }

  try {
    const retry = await prisma.$transaction(async (tx) => {
      const { recipients, token: current } = await loadBroadcastRetry(tx, tenantId, id);
      if (!recipients.length || token !== current) return null;
      const schedule = {
        scheduledAt: null,
        timezone: source.timezone,
        windowStart: source.windowStart,
        windowEnd: source.windowEnd,
      };
      return tx.broadcastCampaign.create({
        data: {
          tenantId,
          name: `Reenvio: ${source.name.replace(/^(Reenvio: )+/, "")}`.slice(0, 100),
          phoneNumberId: source.phoneNumberId,
          template: source.template as Prisma.InputJsonValue,
          namelessTemplate: source.namelessTemplate as Prisma.InputJsonValue ?? Prisma.DbNull,
          media: source.media as Prisma.InputJsonValue ?? Prisma.DbNull,
          campaignId: source.campaignId,
          retryOfCampaignId: source.id,
          status: "queued",
          confirmedBy: userId,
          confirmedByLabel: label,
          confirmedAt: new Date(),
          consentVersion: "whatsapp-opt-in-v1",
          ...schedule,
          nextAttemptAt: nextBroadcastTime(schedule),
          recipients: { createMany: { data: recipients.map((r) => ({
            row: r.row,
            phone: r.phone,
            name: r.name,
            content: r.content,
            parameters: r.parameters as Prisma.InputJsonValue,
            variant: r.variant,
            mediaUrl: r.mediaUrl,
            mediaFilename: r.mediaFilename,
            retryOfRecipientId: r.id,
          })) } },
        },
        select: { id: true },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (!retry) return changed();
    revalidatePath("/disparos");
    return { ok: true as const, id: retry.id, info: "Reenvio confirmado. A fila segue a faixa de horário do disparo original." };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code))
      return changed();
    throw error;
  }
}

export async function pauseBroadcast(id: string) {
  const tenantId = await requireBroadcastAccess();
  if (!(await ownsCampaign(tenantId, id))) return CAMPAIGN_NOT_FOUND;
  await prisma.broadcastCampaign.updateMany({
    where: { id, tenantId, status: "queued" },
    data: {
      status: "paused",
      pausedAt: new Date(),
      error: "Pausado pelo responsável da conta.",
    },
  });
  revalidatePath("/disparos");
  return {
    ok: true,
    info: "Disparo pausado. Quem ainda não recebeu fica aguardando você retomar.",
  };
}

export async function resumeBroadcast(id: string) {
  const tenantId = await requireBroadcastAccess();
  const campaign = await prisma.broadcastCampaign.findFirst({
    where: { id, tenantId, status: "paused" },
  });
  if (!campaign) return { ok: false, error: "Disparo pausado não encontrado." };
  const connection = await getBroadcastConnection(tenantId, campaign.phoneNumberId);
  if (!connection || connection.phoneNumberId !== campaign.phoneNumberId)
    return {
      ok: false,
      error: "Reconecte o mesmo número da Meta usado neste disparo.",
    };
  try {
    const approved = await connection.provider.listBroadcastTemplates({ media: true });
    if (!templatesStillApproved(campaignTemplates(campaign), approved))
      return {
        ok: false,
        error: "O template original precisa estar aprovado e sem alterações.",
      };
  } catch {
    return {
      ok: false,
      error: "Não foi possível consultar a Meta. Tente novamente.",
    };
  }
  await prisma.broadcastCampaign.updateMany({
    where: { id, tenantId, status: "paused" },
    data: {
      status: "queued",
      pausedAt: null,
      error: null,
      retryCount: 0,
      nextAttemptAt: nextBroadcastTime(campaign),
    },
  });
  revalidatePath("/disparos");
  return { ok: true, info: "Disparo retomado." };
}

export async function sendBroadcastTest(id: string, rawPhone: string) {
  const tenantId = await requireBroadcastAccess();
  const phone = normalizeBroadcastPhone(rawPhone);
  if (!phone)
    return { ok: false, error: "Informe o número de teste com DDI e DDD." };
  const campaign = await prisma.broadcastCampaign.findFirst({
    where: { id, tenantId, status: "draft" },
    include: {
      recipients: {
        where: { isTest: false },
        // "main" vem antes de "nameless": o teste usa um contato com nome se houver.
        orderBy: [{ variant: "asc" }, { row: "asc" }],
        take: 1,
      },
    },
  });
  if (!campaign?.recipients[0])
    return { ok: false, error: "Rascunho não encontrado." };
  const existing = await prisma.broadcastRecipient.findUnique({
    where: { campaignId_phone_isTest: { campaignId: id, phone, isTest: true } },
  });
  // "Ignorado" (bloqueado ou pediu para parar) nunca chegou à Meta: o motivo é
  // conferido de novo, senão desbloquear o número não mudaria nada na tela.
  if (existing && existing.status !== "skipped")
    return {
      ok: existing.status === "sent",
      error:
        existing.status === "sent"
          ? undefined
          : (existing.error ??
            "O teste para este número já foi solicitado. Confira o histórico."),
      status: existing.status,
    };
  const connection = await getBroadcastConnection(tenantId, campaign.phoneNumberId);
  if (!connection || connection.phoneNumberId !== campaign.phoneNumberId)
    return {
      ok: false,
      error: "Reconecte o número da Meta usado neste rascunho.",
    };
  try {
    const approved = await connection.provider.listBroadcastTemplates({ media: true });
    if (!templatesStillApproved(campaignTemplates(campaign), approved))
      return { ok: false, error: "O template mudou. Prepare outro rascunho." };
  } catch {
    return { ok: false, error: "Não foi possível validar o template na Meta." };
  }
  const sample = campaign.recipients[0];
  const recipient = await prisma.$transaction(async (tx) => {
    const locked = await tx.broadcastCampaign.updateMany({
      where: {
        id,
        tenantId,
        status: "draft",
        OR: [
          { lastTestAt: null },
          { lastTestAt: { lt: new Date(Date.now() - 30_000) } },
        ],
      },
      data: { lastTestAt: new Date() },
    });
    if (!locked.count) return null;
    if (existing) {
      const reopened = await tx.broadcastRecipient.updateMany({
        where: { id: existing.id, status: "skipped" },
        data: { status: "pending", error: null },
      });
      return reopened.count
        ? tx.broadcastRecipient.findUnique({ where: { id: existing.id } })
        : null;
    }
    if (
      (await tx.broadcastRecipient.count({
        where: { campaignId: id, isTest: true },
      })) >= 5
    )
      return null;
    return tx.broadcastRecipient.upsert({
      where: {
        campaignId_phone_isTest: { campaignId: id, phone, isTest: true },
      },
      update: {},
      create: {
        campaignId: id,
        phone,
        isTest: true,
        row: 0,
        name: "Teste",
        parameters: sample.parameters!,
        content: sample.content,
        variant: sample.variant,
        mediaUrl: sample.mediaUrl,
        mediaFilename: sample.mediaFilename,
      },
    });
  });
  if (!recipient)
    return {
      ok: false,
      error:
        "Aguarde 30 segundos entre testes. Cada rascunho permite até 5 números de teste.",
    };
  const accepted = await sendBroadcastRecipient(
    campaign,
    recipient,
    connection,
  );
  const result = await prisma.broadcastRecipient.findUnique({
    where: { id: recipient.id },
    select: { status: true, error: true },
  });
  revalidatePath("/disparos");
  return {
    ok: accepted || result?.status === "sent",
    status: result?.status,
    error:
      result?.error ??
      (accepted
        ? undefined
        : "Teste não enviado. Confira os contatos do disparo."),
  };
}
