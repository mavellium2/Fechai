import { prisma } from "@/lib/prisma";
import { decryptSecret } from "@/lib/crypto";
import { igsidOf, withinInstagramWindow } from "./identity";
import { sendInstagramText } from "./graph";

/** Prefixo do `Message.whatsappMessageId` das mensagens do Instagram (nunca colide com ids do WhatsApp). */
export const INSTAGRAM_MESSAGE_ID_PREFIX = "ig:";
export const instagramMessageKey = (mid: string) => `${INSTAGRAM_MESSAGE_ID_PREFIX}${mid}`;

export const INSTAGRAM_WINDOW_ERROR =
  "Passaram mais de 24 horas desde a última mensagem do contato — o Instagram não permite responder agora.";

export type InstagramSendFailure = {
  ok: false;
  error: string;
  code: "window" | "token" | "rate" | "connection" | "conversation" | "other";
};
export type InstagramDelivery = { ok: true; messageId: string } | InstagramSendFailure;

/**
 * Entrega um texto ao contato do Direct, SEM gravar mensagem. Confere conexão e
 * janela de 24 h. O token é decifrado só aqui dentro e nunca sai desta função.
 * Token recusado pelo Instagram marca a conexão como "error".
 */
export async function deliverInstagramText(input: {
  tenantId: string;
  conversationId: string;
  text: string;
}): Promise<InstagramDelivery> {
  const { tenantId, conversationId } = input;
  const text = input.text.trim();
  if (!text) return { ok: false, error: "Escreva algo antes de enviar.", code: "other" };

  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, tenantId },
    select: {
      lastInboundAt: true,
      lead: { select: { phone: true } },
      instagramConnection: {
        select: { id: true, tenantId: true, status: true, igUserId: true, accessTokenEncrypted: true },
      },
    },
  });
  const igsid = igsidOf(conversation?.lead.phone);
  if (!conversation || !igsid) return { ok: false, error: "Conversa do Instagram não encontrada.", code: "conversation" };

  const conn = conversation.instagramConnection;
  if (!conn || conn.tenantId !== tenantId || conn.status !== "connected" || !conn.accessTokenEncrypted) {
    return { ok: false, error: "O Instagram está desconectado. Reconecte em Integrações para responder.", code: "connection" };
  }
  if (!withinInstagramWindow(conversation.lastInboundAt)) {
    return { ok: false, error: INSTAGRAM_WINDOW_ERROR, code: "window" };
  }
  const accessToken = decryptSecret(conn.accessTokenEncrypted);
  if (!accessToken) {
    await markConnectionError(tenantId, conn.id, "Não foi possível ler o token salvo. Reconecte o Instagram.");
    return { ok: false, error: "O Instagram precisa ser reconectado em Integrações.", code: "token" };
  }

  const sent = await sendInstagramText({ igUserId: conn.igUserId, accessToken }, igsid, text);
  if (sent.ok) return { ok: true, messageId: sent.messageId };

  const code = sent.code ?? "other";
  if (code === "token") {
    await markConnectionError(tenantId, conn.id, "O Instagram recusou o token. Reconecte a conta.");
    return { ok: false, error: "O Instagram precisa ser reconectado em Integrações.", code: "token" };
  }
  if (code === "window") return { ok: false, error: INSTAGRAM_WINDOW_ERROR, code: "window" };
  return {
    ok: false,
    code: code === "rate" ? "rate" : "other",
    error: code === "rate"
      ? "O Instagram limitou os envios por agora. Tente de novo em instantes."
      : "Não foi possível enviar pelo Instagram. Tente de novo.",
  };
}

async function markConnectionError(tenantId: string, id: string, lastError: string) {
  await prisma.instagramConnection
    .updateMany({ where: { id, tenantId }, data: { status: "error", lastError, lastErrorAt: new Date() } })
    .catch((error) => console.error("[instagram] não foi possível marcar a conexão em erro", error));
}

/**
 * Resposta da equipe pelo painel: entrega e grava a mensagem humana no mesmo
 * formato do WhatsApp (`role: assistant`, `sentBy: human`). Fora da janela de
 * 24 h não envia e devolve `code: "window"`.
 */
export async function sendInstagramReply(input: {
  tenantId: string;
  conversationId: string;
  text: string;
  /** Quem da equipe respondeu; `support` na personificação. */
  author?: { userId: string; support: boolean } | null;
}): Promise<{ ok: true; messageId: string; message: { id: string; createdAt: Date } } | InstagramSendFailure> {
  const text = input.text.trim();
  const delivery = await deliverInstagramText({ ...input, text });
  if (!delivery.ok) return delivery;

  const key = instagramMessageKey(delivery.messageId);
  // A mensagem já saiu: falhar na gravação (ex.: o eco chegou primeiro) não pode virar "não enviado".
  const message = await prisma.message.create({
    data: {
      conversationId: input.conversationId,
      role: "assistant",
      content: text,
      sentBy: "human",
      whatsappMessageId: key,
      ...(input.author ? { sentVia: input.author.support ? "support" : "panel", sentByUserId: input.author.userId } : {}),
    },
    select: { id: true, createdAt: true },
  }).catch(async (error) => {
    console.error("[instagram] mensagem enviada, mas não gravada", error);
    return (await prisma.message.findUnique({ where: { whatsappMessageId: key }, select: { id: true, createdAt: true } }))
      ?? { id: "", createdAt: new Date() };
  });
  return { ok: true, messageId: delivery.messageId, message };
}
