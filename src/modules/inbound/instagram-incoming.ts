import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { decryptSecret } from "@/lib/crypto";
import { rateLimit } from "@/lib/rate-limit";
import { unitAgentId } from "@/modules/units/units";
import { moveLeadToStage } from "@/modules/crm/automatic-stage";
import { appendMessage, getOrCreateConversation } from "@/modules/crm/conversation";
import { closeHandoffNoticesTimed, markHandoffFirstReply } from "@/modules/crm/handoff-notice";
import { resolveAgent, runAgentTurn } from "@/modules/agent-engine/orchestrator";
import { CONTACT_SETTLE_MS } from "@/modules/agent-engine/turn-guards";
import { getUserProfile } from "@/modules/instagram/graph";
import { instagramPhone, isInstagramPhone } from "@/modules/instagram/identity";
import { deliverInstagramText, instagramMessageKey } from "@/modules/instagram/send";
import type { InstagramMessagingEvent } from "@/modules/instagram/events";

export { parseInstagramMessaging } from "@/modules/instagram/events";
export type { InstagramAttachment, InstagramMessagingEvent } from "@/modules/instagram/events";

export type InstagramProcessResult =
  /** O agente respondeu (ou, para anexo, avisou que só lê texto). */
  | { status: "replied"; conversationId: string }
  /** Registrado para a equipe; o agente não respondeu (`reason` diz por quê). */
  | { status: "recorded"; conversationId: string; reason: string }
  /** Nada a fazer (conta desconhecida, repetição, eco já gravado, evento inválido). */
  | { status: "ignored"; reason: "no_connection" | "duplicate" | "deleted" | "invalid" | "rate_limited" | "echo" }
  /** Falha ao responder; a mensagem do contato ficou registrada e a conversa foi sinalizada. */
  | { status: "error"; conversationId: string; reason: string };

/** O que se grava no histórico quando o contato manda mídia (o Direct do agente é só texto). */
export const INSTAGRAM_ATTACHMENT_TEXT = "[anexo]";
export const INSTAGRAM_TEXT_ONLY_NOTICE =
  "Oi! Por aqui eu só consigo ler mensagens de texto. Pode me escrever o que você precisa?";

const ECHO_WINDOW_MS = 15_000;

function isUniqueViolation(error: unknown) {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

async function alreadyRecorded(key: string) {
  return Boolean(await prisma.message.findUnique({ where: { whatsappMessageId: key }, select: { id: true } }));
}

/** Nome e @usuário do contato. Qualquer falha vira "sem perfil": nunca derruba o fluxo. */
async function fetchContactProfile(encryptedToken: string | null, igsid: string) {
  try {
    const token = encryptedToken ? decryptSecret(encryptedToken) : null;
    if (!token) return null;
    const profile = await getUserProfile(token, igsid);
    const name = profile?.name?.trim() || (profile?.username ? `@${profile.username}` : "");
    return name ? name.slice(0, 120) : null;
  } catch {
    return null;
  }
}

/**
 * Um evento de mensagem do Direct, já autenticado pelo webhook. Mesmo fluxo do
 * WhatsApp: acha a conta, cria o contato (`ig:<IGSID>`) e a conversa, roda o
 * agente e responde dentro da janela de 24 h.
 *
 * Idempotência: o `mid` vira `Message.whatsappMessageId` (com prefixo `ig:`,
 * campo que já é único e já serve ao webhook do WhatsApp). Reentrega da Meta não
 * grava nem responde duas vezes.
 */
export async function processIncomingInstagram(event: InstagramMessagingEvent): Promise<InstagramProcessResult> {
  const connection = await systemScope("webhook: conta do Instagram pelo igUserId", () =>
    prisma.instagramConnection.findFirst({
      where: { igUserId: event.entryId, status: "connected" },
      select: { id: true, tenantId: true, unitId: true, agentReplies: true, accessTokenEncrypted: true },
    }),
  );
  if (!connection) return { status: "ignored", reason: "no_connection" };
  if (event.isDeleted) return { status: "ignored", reason: "deleted" };

  const { tenantId } = connection;
  // No eco quem escreveu foi a conta; o contato é o destinatário.
  const contactId = event.isEcho ? event.recipientId : event.senderId;
  if (!event.mid || contactId === event.entryId || !isInstagramPhone(`ig:${contactId}`)) {
    return { status: "ignored", reason: "invalid" };
  }
  const key = instagramMessageKey(event.mid);
  if (await alreadyRecorded(key)) return { status: "ignored", reason: "duplicate" };

  const burst = await rateLimit("instagram:account", event.entryId, 120, 60);
  if (!burst.allowed) {
    console.warn(`[instagram webhook] limite de taxa atingido na conta ${event.entryId}`);
    return { status: "ignored", reason: "rate_limited" };
  }

  const phone = instagramPhone(contactId);
  const content = event.text ?? (event.attachments?.length ? INSTAGRAM_ATTACHMENT_TEXT : "");
  if (!content) return { status: "ignored", reason: "invalid" };

  const link = (conversation: { id: string; instagramConnectionId: string | null }) =>
    conversation.instagramConnectionId === connection.id
      ? Promise.resolve()
      : prisma.conversation.updateMany({
          where: { id: conversation.id, tenantId },
          data: { instagramConnectionId: connection.id },
        });

  try {
    return event.isEcho
      ? await handleEcho({ event, tenantId, phone, key, content, link })
      : await handleInbound({ event, connection, phone, key, content, link });
  } catch (error) {
    // A Meta reentrega: se outra entrega já gravou o mesmo `mid`, não há o que refazer.
    if (isUniqueViolation(error)) return { status: "ignored", reason: "duplicate" };
    throw error;
  }
}

type LinkFn = (conversation: { id: string; instagramConnectionId: string | null }) => Promise<unknown>;

/** A conta escreveu (app do Instagram ou envio nosso): registra sem acionar o agente. */
async function handleEcho(input: {
  event: InstagramMessagingEvent; tenantId: string; phone: string; key: string; content: string; link: LinkFn;
}): Promise<InstagramProcessResult> {
  const { tenantId, phone, key, content } = input;
  const { conversation } = await getOrCreateConversation(tenantId, phone, undefined, { originChannel: "manual" });
  await input.link(conversation);

  // Resposta que acabamos de enviar (agente ou painel): o eco pode chegar antes de a mensagem ganhar o id.
  const sentNow = await prisma.message.findFirst({
    where: {
      conversationId: conversation.id, role: "assistant", content,
      createdAt: { gte: new Date(Date.now() - ECHO_WINDOW_MS) },
    },
    select: { id: true, whatsappMessageId: true },
  });
  if (sentNow) {
    if (!sentNow.whatsappMessageId) {
      await prisma.message.updateMany({ where: { id: sentNow.id, whatsappMessageId: null }, data: { whatsappMessageId: key } })
        .catch(() => {});
    }
    return { status: "ignored", reason: "echo" };
  }

  // Equipe respondeu pelo app do Instagram: mensagem humana, e o agente sai da conversa (como o fromMe do WhatsApp).
  const responsible = conversation.isTest ? null : conversation.assignedUserId ?? null;
  const sent = await appendMessage(
    conversation.id, "assistant", content, "human", key, undefined, undefined, undefined,
    { via: "phone", userId: responsible },
  );
  await prisma.conversation.update({
    where: { tenantId, id: conversation.id },
    data: { needsHuman: false, agentPaused: true, closedAt: null },
  });
  const repliedAt = sent?.createdAt ?? new Date();
  await closeHandoffNoticesTimed(tenantId, conversation.id, { status: "assumed", via: "phone", userId: responsible }, repliedAt);
  if (!conversation.isTest) {
    await markHandoffFirstReply(tenantId, conversation.id, repliedAt);
    await moveLeadToStage(tenantId, null, "human", "user", {
      reason: "human_reply", conversationId: conversation.id, key: sent?.id, at: sent?.createdAt,
    });
  }
  return { status: "recorded", conversationId: conversation.id, reason: "resposta da equipe pelo Instagram" };
}

async function handleInbound(input: {
  event: InstagramMessagingEvent;
  connection: { id: string; tenantId: string; unitId: string | null; agentReplies: boolean; accessTokenEncrypted: string | null };
  phone: string; key: string; content: string; link: LinkFn;
}): Promise<InstagramProcessResult> {
  const { event, connection, phone, key, content } = input;
  const { tenantId } = connection;
  const textOnly = !event.text;

  let { lead, conversation } = await getOrCreateConversation(
    tenantId, phone, undefined, { originChannel: "instagram" },
  );
  // Contato sem nome: tenta o perfil (nome ou @usuário). A equipe pode editar depois; nunca sobrescrevemos.
  if (!lead.isTest && !lead.name && !lead.nameEditedAt) {
    const profileName = await fetchContactProfile(connection.accessTokenEncrypted, event.senderId);
    if (profileName) {
      ({ lead, conversation } = await getOrCreateConversation(
        tenantId, phone, profileName, { originChannel: "instagram", whatsappName: profileName },
      ));
    }
  }
  await input.link(conversation);

  // Conversa sem agente, numa conta de unidade com agente próprio, fica com o da unidade.
  const unitAgent = conversation.agentId ? null : await unitAgentId(tenantId, connection.unitId);
  const agent = await resolveAgent(tenantId, conversation.agentId ?? unitAgent ?? undefined);
  if (unitAgent && agent?.id === unitAgent) {
    await prisma.conversation.updateMany({ where: { id: conversation.id, tenantId, agentId: null }, data: { agentId: unitAgent } });
  }

  const record = () => appendMessage(conversation.id, "user", content, undefined, key);

  // A equipe escolheu que só ela responde o Direct desta conta.
  if (!connection.agentReplies) {
    await record();
    return { status: "recorded", conversationId: conversation.id, reason: "agente não responde no Instagram" };
  }

  if (textOnly) return handleAttachment({ tenantId, conversation, agent, record });

  const { reply, status, replyMessageId } = await runAgentTurn({
    tenantId,
    conversationId: conversation.id,
    leadId: lead.id,
    agentId: conversation.agentId ?? unitAgent ?? undefined,
    userMessage: content,
    incomingMessageKeyId: key,
    // Várias mensagens seguidas do contato geram uma única resposta, como no WhatsApp.
    settleMs: CONTACT_SETTLE_MS,
  });
  if (status !== "ok" || !reply) return { status: "recorded", conversationId: conversation.id, reason: status };

  const delivery = await deliverInstagramText({ tenantId, conversationId: conversation.id, text: reply });
  if (!delivery.ok) {
    console.error(`[instagram] resposta do agente não entregue (${delivery.code})`);
    await prisma.conversation.updateMany({ where: { id: conversation.id, tenantId }, data: { needsHuman: true } });
    return { status: "error", conversationId: conversation.id, reason: delivery.code };
  }
  if (replyMessageId) {
    await prisma.message.updateMany({
      where: { id: replyMessageId, conversationId: conversation.id },
      data: { whatsappMessageId: instagramMessageKey(delivery.messageId) },
    }).catch(() => {});
  }
  return { status: "replied", conversationId: conversation.id };
}

/** Foto, áudio, figurinha, compartilhamento: grava "[anexo]" e avisa uma única vez que só lê texto. */
async function handleAttachment(input: {
  tenantId: string;
  conversation: { id: string; agentPaused: boolean };
  agent: { enabled: boolean } | null;
  record: () => Promise<unknown>;
}): Promise<InstagramProcessResult> {
  const { tenantId, conversation, agent } = input;
  await input.record();
  if (conversation.agentPaused || !agent?.enabled) {
    return { status: "recorded", conversationId: conversation.id, reason: "anexo com o agente parado" };
  }
  const last = await prisma.message.findFirst({
    where: { conversationId: conversation.id, role: "assistant" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { content: true },
  });
  if (last?.content === INSTAGRAM_TEXT_ONLY_NOTICE) {
    return { status: "recorded", conversationId: conversation.id, reason: "aviso de anexo já enviado" };
  }
  const delivery = await deliverInstagramText({ tenantId, conversationId: conversation.id, text: INSTAGRAM_TEXT_ONLY_NOTICE });
  if (!delivery.ok) return { status: "error", conversationId: conversation.id, reason: delivery.code };
  await prisma.message.create({
    data: {
      conversationId: conversation.id, role: "assistant", content: INSTAGRAM_TEXT_ONLY_NOTICE, sentBy: "agent",
      whatsappMessageId: instagramMessageKey(delivery.messageId),
    },
  }).catch(() => console.error("[instagram] aviso de anexo enviado, mas não gravado"));
  return { status: "replied", conversationId: conversation.id };
}
