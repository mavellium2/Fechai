import { createHash } from "node:crypto";
import { isBunnyConfigured, isPrivateBunnyAudioConfigured, readBunnyAudio, uploadPrivateBunnyAudio } from "@/lib/bunny";
import { prisma } from "@/lib/prisma";
import { walkLegacyAudioReferences } from "./legacy-audio-inventory";
import { resolveVoiceObject } from "./storage";

const MAX_AUDIO_BYTES = 64 * 1024 * 1024;
export type LegacyAudioMode = "inventario" | "verificar" | "copiar";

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

async function inspectObject(path: string, mime: string, mode: "verificar" | "copiar") {
  const source = await readObject(path, "legacy", mode === "copiar");
  if (!source) return "sourceMissing";
  const destination = await readObject(path, "private");
  if (destination) return sameObject(source, destination) ? "matching" : "conflicts";
  if (mode === "verificar") return "copyPending";
  if (!source.content || !await uploadPrivateBunnyAudio(path, source.content, mime)) return "failures";
  const written = await readObject(path, "private");
  return written && sameObject(source, written) ? "copied" : "failures";
}

export async function migrateLegacyAudio(tenantId: string, mode: LegacyAudioMode) {
  if (!/^[\w-]{1,100}$/.test(tenantId)) throw new Error("Informe uma conta válida.");
  if (!process.env.BUNNY_PULL_ZONE) throw new Error("Configure BUNNY_PULL_ZONE para identificar as referências legadas.");
  if (mode !== "inventario" && (!isBunnyConfigured() || !isPrivateBunnyAudioConfigured())) {
    throw new Error("Configure as credenciais das duas origens e confira se as zonas são distintas.");
  }
  if (!await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } })) {
    throw new Error("Conta indisponível para a migração.");
  }

  const objects = new Set<string>();
  const result = {
    references: 0, objects: 0, duplicates: 0, invalid: 0,
    matching: 0, copyPending: 0, copied: 0, sourceMissing: 0, conflicts: 0, failures: 0,
  };
  await walkLegacyAudioReferences(tenantId, async (item) => {
    result.references++;
    const object = item?.tenantId === tenantId && !item.value.startsWith("private:")
      ? resolveVoiceObject({ reference: item.value, tenantId, conversationId: item.conversationId }) : null;
    if (!object) {
      result.invalid++;
      return;
    }
    if (objects.has(object.path)) {
      result.duplicates++;
      return;
    }
    objects.add(object.path);
    result.objects++;
    if (mode === "inventario") return;

    try {
      const outcome = await inspectObject(object.path, object.mime, mode);
      result[outcome]++;
    } catch {
      result.failures++;
    }
  });
  return result;
}
