import { randomUUID } from "node:crypto";
import { isPrivateBunnyAudioConfigured, readBunnyAudio, removeBunnyAudio, uploadPrivateBunnyAudio } from "@/lib/bunny";
import { migratedVoicePath, voiceFolder } from "@/lib/voice-path";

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
  const path = voiceFolder(input.tenantId, input.conversationId) + `${randomUUID()}.${ext}`;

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
  const pending = reference.match(/^migrating:[a-f0-9]{64}:(voz\/.+)$/);
  if (pending) return pending[1];
  if (!process.env.BUNNY_PULL_ZONE) return null;
  try {
    const url = new URL(reference);
    if (url.origin !== `https://${process.env.BUNNY_PULL_ZONE}` || url.username || url.password || url.search || url.hash) return null;
    return decodeURIComponent(url.pathname.slice(1));
  } catch {
    return null;
  }
}

export type VoiceReference = {
  reference: string;
  tenantId: string;
  conversationId: string;
};

export function resolveVoiceObject(input: VoiceReference) {
  const path = storedAudioPath(input.reference);
  if (!path) return null;
  const folder = input.reference.startsWith(PRIVATE_PREFIX) && path.startsWith("voz-v2/")
    ? voiceFolder(input.tenantId, input.conversationId)
    : `voz/${input.tenantId}/${input.conversationId}/`;
  if (!path.startsWith(folder)) return null;
  const file = path.slice(folder.length).match(/^[\w-]+\.(m4a|mp3|wav|webm|ogg)$/);
  if (!file || !/^[\w-]+$/.test(input.tenantId) || !/^[\w-]+$/.test(input.conversationId)) return null;
  return { path, mime: AUDIO_TYPES[file[1] as keyof typeof AUDIO_TYPES] };
}

/** Agrupa o endereço antigo, as cópias e a referência transitória sem expor a URL. */
export function voiceObjectKey(input: VoiceReference): string | null {
  const object = resolveVoiceObject(input);
  if (!object) return null;
  return object.path.startsWith("voz-v2/") ? object.path : migratedVoicePath(object.path);
}

/** O chamador autoriza a eliminação e verifica o compartilhamento entre registros. */
export async function deleteVoiceObject(input: VoiceReference): Promise<boolean> {
  const object = resolveVoiceObject(input);
  if (!object || !isPrivateBunnyAudioConfigured()) return false;
  if (!input.reference.startsWith(PRIVATE_PREFIX)) {
    if (!input.reference.startsWith("migrating:")
      && input.reference !== `https://${process.env.BUNNY_PULL_ZONE}/${object.path}`) return false;
    if (!await removeBunnyAudio(object.path, "legacy")) return false;
    if (!await removeBunnyAudio(migratedVoicePath(object.path), "private")) return false;
  }
  return removeBunnyAudio(object.path, "private");
}

export async function readVoiceMessage(input: VoiceReference & {
  range: string | null;
  signal: AbortSignal;
}) {
  const { reference, range, signal } = input;
  const object = resolveVoiceObject(input);
  if (!object) return null;
  const { path, mime } = object;

  const privateReference = reference.startsWith(PRIVATE_PREFIX);
  const privatePath = privateReference ? path : migratedVoicePath(path);
  let upstream = await readBunnyAudio(privatePath, "private", range, signal);
  // A primeira versão da cópia usava o mesmo caminho nas duas origens.
  if (!privateReference && !reference.startsWith("migrating:") && (!upstream || upstream.status === 404)) {
    await upstream?.body?.cancel();
    upstream = await readBunnyAudio(path, "private", range, signal);
    if (!upstream || upstream.status === 404) {
      await upstream?.body?.cancel();
      upstream = await readBunnyAudio(path, "legacy", range, signal);
    }
  }
  return upstream ? { upstream, mime } : null;
}
