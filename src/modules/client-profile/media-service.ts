import { randomUUID } from "node:crypto";
import { deleteFromBunny, isBunnyConfigured, uploadToBunny } from "@/lib/bunny";
import { prisma } from "@/lib/prisma";
import { MAX_MEDIA_PER_CLIENT, sniffMedia, type MediaKind } from "./media-file";

/** Arquivos do cliente (logo, identidade, fotos). Quem chama já conferiu `requireSuperadmin`. */

const PREFIX = "client-media/";

export const listMedia = (tenantId: string) => prisma.clientMedia.findMany({ where: { tenantId }, orderBy: [{ createdAt: "desc" }, { id: "asc" }] });

export async function addMedia(input: { tenantId: string; kind: MediaKind; title: string; bytes: Buffer; actorLabel: string }) {
  const { tenantId, kind, title, bytes, actorLabel } = input;
  const type = sniffMedia(bytes);
  if (!type) return { ok: false as const, error: "Use JPG, PNG, WebP ou PDF." };
  if (await prisma.clientMedia.count({ where: { tenantId } }) >= MAX_MEDIA_PER_CLIENT) {
    return { ok: false as const, error: `Limite de ${MAX_MEDIA_PER_CLIENT} arquivos por cliente.` };
  }
  // Sem CDN, só fora de produção, o arquivo vai embutido no endereço para dar para testar.
  const stored = !isBunnyConfigured() && process.env.NODE_ENV !== "production"
    ? { ok: true as const, url: `data:${type.mime};base64,${bytes.toString("base64")}` }
    : await uploadToBunny(`${PREFIX}${tenantId}/${randomUUID()}.${type.extension}`, bytes, type.mime);
  if (!stored.ok) return { ok: false as const, error: "Não foi possível guardar o arquivo. Tente de novo." };
  await prisma.clientMedia.create({ data: { tenantId, kind, title, url: stored.url, mime: type.mime, size: bytes.length, createdByLabel: actorLabel } });
  return { ok: true as const };
}

export async function removeMedia(tenantId: string, id: string) {
  const media = await prisma.clientMedia.findFirst({ where: { id, tenantId } });
  if (!media) return null;
  await prisma.clientMedia.deleteMany({ where: { id, tenantId } });
  if (!media.url.startsWith("data:")) {
    const path = new URL(media.url).pathname.replace(/^\/+/, "");
    if (path.startsWith(`${PREFIX}${tenantId}/`)) await deleteFromBunny(path);
  }
  return media;
}
