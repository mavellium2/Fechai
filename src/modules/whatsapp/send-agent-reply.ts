import { sameBroadcastTemplate } from "@/modules/broadcasts/template";
import { previewNotice, type RecessTemplate } from "@/modules/agent-engine/recesses";
import { prisma } from "@/lib/prisma";
import { speakReply } from "@/modules/voice/reply";
import { storeVoiceMessage } from "@/modules/voice/storage";
import type { WhatsAppProvider } from "./provider";

/** Entrega uma resposta já gerada pelo agente, tanto no webhook quanto na retomada. */
export async function sendAgentReply(input: {
  tenantId: string;
  conversationId: string;
  phone: string;
  externalId: string;
  provider: WhatsAppProvider;
  reply: string;
  recessTemplate?: RecessTemplate;
  replyMessageId?: string;
  incomingWasAudio: boolean;
  agent: {
    speakReplies: boolean;
    voiceId: string | null;
    speechBlocklist: string | null;
    voiceStyle: string | null;
  } | null;
  /** Arquivos da campanha pedidos pelo agente (`send_campaign_media`): saem depois do texto. */
  media?: { assetId: string; url: string; kind: string; name: string; mime: string }[];
}): Promise<void> {
  let text = input.reply;
  const template = input.recessTemplate;
  if (template) {
    const notice = previewNotice(template);
    if (text === notice || text.startsWith(notice + "\n\n")) {
      const { provider, phone, externalId } = input;
      let noticeId: string | null = null;
      try {
        if (provider.name === "meta") {
          // O número da conversa pode usar outra conta Meta com um modelo homônimo.
          const approved = await provider.listBroadcastTemplates?.();
          if (!provider.sendBroadcastTemplate || !approved?.some(t => sameBroadcastTemplate(t, template))) {
            throw new Error("Modelo indisponível neste número.");
          }
          noticeId = await provider.sendBroadcastTemplate(phone, template, template.values);
        } else {
          noticeId = await provider.sendMessage(externalId, phone, notice);
        }
      } catch {
        console.error("[whatsapp] falha no aviso de recesso, sem reenvio automático");
      }
      text = text.slice(notice.length).trim();
      if (!text) {
        if (input.replyMessageId && noticeId) await prisma.message.update({
          where: { id: input.replyMessageId }, data: { whatsappMessageId: noticeId },
        }).catch(() => {});
        return sendCampaignMedia(input);
      }
    }
  }
  const spoken = await speakReply({
    text,
    settings: {
      speakReplies: input.agent?.speakReplies ?? false,
      voiceId: input.agent?.voiceId ?? null,
      speechBlocklist: input.agent?.speechBlocklist ?? "",
      voiceStyle: input.agent?.voiceStyle ?? null,
    },
    incomingWasAudio: input.incomingWasAudio,
  });

  const reply = input.provider.reply ?? input.provider;
  let keyId: string | null = null;
  let sentAudio = false;
  if (spoken.spoken) {
    try {
      keyId = await reply.sendAudio(input.externalId, input.phone, {
        base64: spoken.audio.toString("base64"),
        mime: spoken.mime,
      });
      sentAudio = true;
    } catch (error) {
      console.error("[whatsapp] falha ao enviar áudio do agente; tentando texto", error);
    }
  }
  if (!sentAudio) {
    keyId = await reply.sendMessage(input.externalId, input.phone, text);
  }

  const audioUrl = sentAudio && spoken.spoken
    ? await storeVoiceMessage({
        tenantId: input.tenantId,
        conversationId: input.conversationId,
        audio: spoken.audio,
        mime: spoken.mime,
      })
    : null;
  if (input.replyMessageId && (keyId || audioUrl)) {
    await prisma.message.update({
      where: { id: input.replyMessageId },
      data: { whatsappMessageId: keyId, audioUrl },
    }).catch(() => {});
  }

  await sendCampaignMedia(input);
}

const MEDIA_KINDS = new Set(["image", "video", "pdf", "audio"]);

/**
 * Os arquivos da campanha, um por um, pelo mesmo número da resposta. Falha de
 * um arquivo não derruba a conversa nem os outros: o texto já foi entregue.
 */
async function sendCampaignMedia(input: {
  conversationId: string;
  phone: string;
  externalId: string;
  provider: WhatsAppProvider;
  media?: { assetId: string; url: string; kind: string; name: string; mime: string }[];
}): Promise<void> {
  const reply = input.provider.reply ?? input.provider;
  if (!input.media?.length || !reply.sendMediaUrl) return;
  for (const item of input.media) {
    if (!MEDIA_KINDS.has(item.kind)) continue;
    try {
      await reply.sendMediaUrl(input.externalId, input.phone, {
        url: item.url,
        kind: item.kind as "image" | "video" | "pdf" | "audio",
        fileName: item.name,
        mime: item.mime,
      });
    } catch (error) {
      console.error("[whatsapp] arquivo da campanha não enviado", input.conversationId, item.assetId, error);
    }
  }
}
