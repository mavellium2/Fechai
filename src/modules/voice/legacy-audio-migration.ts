import { createHash } from "node:crypto";
import {
  isBunnyConfigured, isLegacyAudioBlocked, isPrivateBunnyAudioConfigured,
  readBunnyAudio, removeBunnyAudio, uploadPrivateBunnyAudio,
} from "@/lib/bunny";
import { prisma } from "@/lib/prisma";
import { migratedVoicePath } from "@/lib/voice-path";
import { replaceAudioReferences, walkLegacyAudioReferences, withActiveAudioReference } from "./legacy-audio-inventory";
import { resolveVoiceObject } from "./storage";

const MAX_AUDIO_BYTES = 64 * 1024 * 1024;
export type LegacyAudioMode = "inventario" | "verificar" | "copiar" | "verificar-bloqueio" | "finalizar";

async function readObject(path: string, zone: "legacy" | "private", keepBytes = false) {
  const response = await readBunnyAudio(path, zone, null, AbortSignal.timeout(60_000));
  if (!response) throw new Error("Origem indisponível.");
  if (response.status === 404) {
    await response.body?.cancel().catch(() => {});
    return null;
  }

  const contentLength = response.headers.get("content-length");
  const contentEncoding = response.headers.get("content-encoding");
  if (response.status !== 200 || !response.body || response.headers.has("content-range")
    || (contentEncoding && contentEncoding !== "identity")
    || (contentLength !== null && Number(contentLength) > MAX_AUDIO_BYTES)) {
    await response.body?.cancel().catch(() => {});
    throw new Error("A leitura completa do áudio falhou.");
  }

  const hash = createHash("sha256");
  const chunks: Uint8Array[] = [];
  const reader = response.body.getReader();
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_AUDIO_BYTES) throw new Error("O áudio excede o limite de cópia.");
      hash.update(value);
      if (keepBytes) chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  if (bytes === 0 || (contentLength !== null && bytes !== Number(contentLength))) {
    throw new Error("A leitura do áudio ficou incompleta.");
  }
  return { bytes, digest: hash.digest("hex"), content: keepBytes ? Buffer.concat(chunks, bytes) : null };
}

type Digest = { bytes: number; digest: string };
function sameObject(source: Digest, destination: Digest) {
  return source.bytes === destination.bytes && source.digest === destination.digest;
}

async function inspectObject(path: string, item: LegacyObject, mode: "verificar" | "copiar") {
  const target = migratedVoicePath(path);
  const source = await readObject(path, "legacy", mode === "copiar");
  if (!source) return "sourceMissing";
  const compareOrCopy = async (): Promise<"matching" | "conflicts" | "copyPending" | "failures" | "copied"> => {
    const destination = await readObject(target, "private");
    if (destination) return sameObject(source, destination) ? "matching" : "conflicts";
    if (mode === "verificar") return "copyPending";
    if (!source.content || !await uploadPrivateBunnyAudio(target, source.content, item.mime)) return "failures";
    const written = await readObject(target, "private");
    return written && sameObject(source, written) ? "copied" : "failures";
  };
  return mode === "copiar" ? withActiveAudioReference(item, compareOrCopy) : compareOrCopy();
}

type LegacyObject = { value: string; tenantId: string; conversationId: string; mime: string; count: number };

async function finalize(path: string, item: LegacyObject) {
  const target = migratedVoicePath(path);
  const destination = await readObject(target, "private");
  if (!destination) return "copyPending";
  const pending = `migrating:${destination.digest}:${path}`;
  const resuming = item.value === pending;
  if (!resuming && item.value !== `https://${process.env.BUNNY_PULL_ZONE}/${path}`) return "conflicts";
  const source = await readObject(path, "legacy");
  if (!source && !resuming) return "sourceMissing";
  if (source && !sameObject(source, destination)) return "conflicts";
  if (!await isLegacyAudioBlocked(path)) return "publicUnconfirmed";

  // A referência transitória comprova a cópia antes do DELETE. Depois de uma
  // interrupção é possível repetir o purge mesmo que a origem já tenha sumido.
  if (!resuming) await replaceAudioReferences(item, item.count, pending);
  if (!await removeBunnyAudio(path, "legacy")) return "failures";
  await replaceAudioReferences({ ...item, value: pending }, item.count, `private:${target}`);
  return "finalized";
}

export async function migrateLegacyAudio(tenantId: string, mode: LegacyAudioMode, confirmedAccount?: string) {
  if (!/^[\w-]{1,100}$/.test(tenantId)) throw new Error("Informe uma conta válida.");
  if (!process.env.BUNNY_PULL_ZONE) throw new Error("Configure BUNNY_PULL_ZONE para identificar as referências legadas.");
  if (mode === "finalizar" && (confirmedAccount !== tenantId || !process.env.BUNNY_API_KEY)) {
    throw new Error("Confirme a conta e configure a chave de purge.");
  }
  if (mode !== "inventario" && mode !== "verificar-bloqueio" && (!isBunnyConfigured() || !isPrivateBunnyAudioConfigured())) {
    throw new Error("Configure as credenciais das duas origens e confira se as zonas são distintas.");
  }
  if (!await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } })) {
    throw new Error("Conta indisponível para a migração.");
  }

  const objects = new Map<string, LegacyObject>();
  const result = {
    references: 0, objects: 0, duplicates: 0, invalid: 0,
    matching: 0, copyPending: 0, copied: 0, sourceMissing: 0, conflicts: 0, failures: 0,
    publicBlocked: 0, publicUnconfirmed: 0, finalized: 0, pendingFinalization: 0,
  };
  await walkLegacyAudioReferences(tenantId, async (item) => {
    result.references++;
    const object = item?.tenantId === tenantId && !item.value.startsWith("private:")
      ? resolveVoiceObject({ reference: item.value, tenantId, conversationId: item.conversationId }) : null;
    if (!object || !item) {
      result.invalid++;
      return;
    }
    if ((mode === "verificar-bloqueio" || mode === "finalizar") && !item.value.startsWith("migrating:")
      && item.value !== `https://${process.env.BUNNY_PULL_ZONE}/${object.path}`) {
      // Uma variante de cache pode servir conteúdo mesmo com o caminho canônico bloqueado.
      result.invalid++;
      return;
    }
    const previous = objects.get(object.path);
    if (previous) {
      result.duplicates++;
      if (mode === "finalizar" && previous.value !== item.value) result.invalid++;
      previous.count++;
      return;
    }
    objects.set(object.path, { ...item, mime: object.mime, count: 1 });
    result.objects++;
  });
  if (mode === "finalizar" && result.invalid) return result;
  for (const [path, item] of objects) {
    try {
      if (mode === "verificar-bloqueio") {
        if (await isLegacyAudioBlocked(path)) result.publicBlocked++;
        else result.publicUnconfirmed++;
      } else if (mode === "finalizar") {
        result[await finalize(path, item)]++;
      } else if (item.value.startsWith("migrating:")) {
        result.pendingFinalization++;
      } else if (mode !== "inventario") {
        result[await inspectObject(path, item, mode)]++;
      }
    } catch {
      result.failures++;
    }
  }
  return result;
}
