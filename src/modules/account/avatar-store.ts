import { randomUUID } from "node:crypto";
import { deleteFromBunny, isBunnyConfigured, uploadToBunny } from "@/lib/bunny";
import { logProtectedFailure } from "@/lib/protected-log";
import type { AvatarMime } from "./avatar-file";

/**
 * Guarda a foto e devolve o endereço dela. Cada envio é um arquivo novo, então
 * o cache da CDN nunca mostra a foto antiga. Sem CDN configurada, só fora de
 * produção, a imagem vai embutida no próprio endereço para dar para testar.
 */
export async function storeAvatar(
  tenantId: string,
  userId: string,
  bytes: Buffer,
  mime: AvatarMime,
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  if (!isBunnyConfigured() && process.env.NODE_ENV !== "production") {
    return { ok: true, url: `data:${mime};base64,${bytes.toString("base64")}` };
  }
  return uploadToBunny(`avatars/${tenantId}/${userId}-${randomUUID()}.${mime.split("/")[1]}`, bytes, mime);
}

/** Apaga da CDN a foto que deixou de valer. Nunca lança. */
export async function discardAvatar(url: string | null | undefined): Promise<void> {
  if (!url || url.startsWith("data:")) return;
  try {
    const path = new URL(url).pathname.replace(/^\/+/, "");
    if (path.startsWith("avatars/")) await deleteFromBunny(path);
  } catch {
    logProtectedFailure("[account] falha ao apagar foto antiga");
  }
}
