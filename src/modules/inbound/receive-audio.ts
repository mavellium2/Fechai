import { transcribeAudio } from "@/modules/ai/transcribe";
import { audioDurationSeconds } from "@/modules/voice/received-audio";
import { storeVoiceMessage } from "@/modules/voice/storage";
import type { IncomingMessage, WhatsAppProvider } from "@/modules/whatsapp/provider";

/** Baixa, guarda e (se pedido) transcreve o áudio. Nunca lança: devolve o que conseguiu. */
export async function receiveAudio(input: {
  incoming: IncomingMessage;
  provider: WhatsAppProvider;
  tenantId: string;
  conversationId: string;
  transcribe: boolean;
}): Promise<{ audioUrl: string | null; transcript: string | null; seconds: number | null }> {
  const { incoming, provider, tenantId, conversationId } = input;
  // A Evolution já informa a duração; a Meta não, e ela sai do arquivo baixado.
  let seconds = incoming.audioSeconds ?? null;
  const mediaKey = incoming.mediaId ?? incoming.messageKeyId;
  if (!mediaKey) return { audioUrl: null, transcript: null, seconds };

  let audioUrl: string | null = null;
  try {
    const { base64, mime } = await provider.getMediaAsBase64(
      incoming.instanceExternalId,
      mediaKey,
    );
    const audio = Buffer.from(base64, "base64");
    if (audio.length === 0) throw new Error("áudio vazio");
    seconds ??= audioDurationSeconds(audio);
    audioUrl = await storeVoiceMessage({
      tenantId,
      conversationId,
      audio,
      mime,
    });
    const transcript = input.transcribe
      ? await transcribeAudio(base64, mime)
      : null;
    return { audioUrl, transcript, seconds };
  } catch {
    console.error("[whatsapp webhook] falha ao processar áudio");
    return { audioUrl, transcript: null, seconds };
  }
}
