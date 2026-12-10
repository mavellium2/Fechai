import { randomUUID } from "node:crypto";
import { readBunnyAudio, uploadPrivateBunnyAudio } from "@/lib/bunny";

const PRIVATE_PREFIX = "private:";
const AUDIO_TYPES = {
  m4a: "audio/mp4",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  webm: "audio/webm",
  ogg: "audio/ogg",
} as const;

/** Guarda o áudio sem Pull Zone e devolve uma referência interna (best effort). */
export async function storeVoiceMessage(input: {
  tenantId: string;
  conversationId: string;
  audio: Buffer;
  mime: string;
}): Promise<string | null> {
  const ext = extensionFor(input.mime);
  const path = `voz/${input.tenantId}/${input.conversationId}/${randomUUID()}.${ext}`;

  try {
    if (await uploadPrivateBunnyAudio(path, input.audio, AUDIO_TYPES[ext])) return PRIVATE_PREFIX + path;
  } catch {
    // O envio ou recebimento no WhatsApp já ocorreu. Preserve o texto no histórico.
  }
  console.error("[voice] não foi possível guardar o áudio privado");
  return null;
}

function extensionFor(mime: string): keyof typeof AUDIO_TYPES {
  const type = mime.split(";")[0].trim();
  if (type.includes("mp4") || type.includes("m4a")) return "m4a";
  if (type.includes("mpeg") || type.includes("mp3")) return "mp3";
  if (type.includes("wav")) return "wav";
  if (type.includes("webm")) return "webm";
  return "ogg";
}

/** A URL legada identifica um objeto. Ela nunca é usada como destino HTTP. */
function storedAudioPath(reference: string) {
  if (reference.startsWith(PRIVATE_PREFIX)) return reference.slice(PRIVATE_PREFIX.length);
  if (!process.env.BUNNY_PULL_ZONE) return null;
  try {
    const url = new URL(reference);
    if (url.origin !== `https://${process.env.BUNNY_PULL_ZONE}` || url.username || url.password || url.search || url.hash) return null;
    return decodeURIComponent(url.pathname.slice(1));
  } catch {
    return null;
  }
}

export function resolveVoiceObject(input: {
  reference: string;
  tenantId: string;
  conversationId: string;
}) {
  const path = storedAudioPath(input.reference);
  const object = path?.match(/^voz\/([\w-]+)\/([\w-]+)\/[\w-]+\.(m4a|mp3|wav|webm|ogg)$/);
  if (!path || !object || object[1] !== input.tenantId || object[2] !== input.conversationId) return null;
  return { path, mime: AUDIO_TYPES[object[3] as keyof typeof AUDIO_TYPES] };
}

export async function readVoiceMessage(input: {
  reference: string;
  tenantId: string;
  conversationId: string;
  range: string | null;
  signal: AbortSignal;
}) {
  const { reference, range, signal } = input;
  const object = resolveVoiceObject(input);
  if (!object) return null;
  const { path, mime } = object;

  let upstream = await readBunnyAudio(path, "private", range, signal);
  // Durante a cópia, o mesmo caminho pode existir só na zona original. Leia a
  // origem autenticada enquanto o legado migra e prefira a cópia privada.
  if (!reference.startsWith(PRIVATE_PREFIX) && (!upstream || upstream.status === 404)) {
    await upstream?.body?.cancel();
    upstream = await readBunnyAudio(path, "legacy", range, signal);
  }
  return upstream ? { upstream, mime } : null;
}
