// Cliente da BunnyCDN (Storage Zone dedicada do fechai). Mesmo padrão usado no
// projeto janus: PUT direto no host de storage, leitura pela pull zone.
import { logProtectedFailure } from "./protected-log";
import { voiceTenantFolder } from "./voice-path";

type UploadResult = { ok: true; url: string } | { ok: false; error: string };

function readConfig() {
  const host = process.env.BUNNY_HOST;
  const storageZone = process.env.BUNNY_STORAGE_ZONE;
  const accessKey = process.env.BUNNY_ACCESS_KEY;
  const pullZone = process.env.BUNNY_PULL_ZONE;
  if (!host || !storageZone || !accessKey || !pullZone) return null;
  return { host, storageZone, accessKey, pullZone };
}

function readAudioConfig() {
  const host = process.env.BUNNY_AUDIO_HOST?.trim();
  const storageZone = process.env.BUNNY_AUDIO_STORAGE_ZONE?.trim();
  const accessKey = process.env.BUNNY_AUDIO_ACCESS_KEY;
  if (!host || !storageZone || !accessKey || storageZone.toLowerCase() === process.env.BUNNY_STORAGE_ZONE?.trim().toLowerCase()) return null;
  return { host, storageZone, accessKey };
}

export function isBunnyConfigured(): boolean {
  return readConfig() !== null;
}

export function isPrivateBunnyAudioConfigured(): boolean {
  return readAudioConfig() !== null;
}

/**
 * Caminho pronto para entrar numa URL. Partes do caminho vêm de ids que chegam
 * na requisição: `..`, `?` ou `#` não podem levar a chamada (que carrega a chave
 * da storage zone) para outro lugar. Null = caminho recusado.
 */
function safePath(path: string): string | null {
  const parts = path.split("/");
  if (parts.some((part) => !part || part === "." || part === "..")) return null;
  return parts.map(encodeURIComponent).join("/");
}

/** `URL.pathname` já vem codificado; volta ao texto para não codificar duas vezes. */
function decoded(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** A zona de áudio é independente e não tem Pull Zone. */
export async function uploadPrivateBunnyAudio(path: string, body: Buffer, contentType: string): Promise<boolean> {
  const config = readAudioConfig();
  const target = safePath(path);
  if (!config || !target) return false;

  const response = await fetch(`https://${config.host}/${encodeURIComponent(config.storageZone)}/${target}`, {
    method: "PUT",
    headers: { AccessKey: config.accessKey, "Content-Type": contentType },
    body: body as BodyInit,
    redirect: "error",
    signal: AbortSignal.timeout(60_000),
  });
  await response.body?.cancel();
  return response.ok;
}

/** Lê sempre com credencial na origem. O host e a zona vêm apenas da configuração. */
export function readBunnyAudio(path: string, zone: "private" | "legacy", range: string | null, signal: AbortSignal) {
  const config = zone === "private" ? readAudioConfig() : readConfig();
  const target = safePath(path);
  if (!config || !target) return null;

  return fetch(`https://${config.host}/${encodeURIComponent(config.storageZone)}/${target}`, {
    headers: { AccessKey: config.accessKey, "Accept-Encoding": "identity", ...(range ? { Range: range } : {}) },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
  });
}

/** Na exclusão de uma conta, remove somente a pasta de áudio daquela conta. */
export async function deleteBunnyTenantAudio(tenantId: string): Promise<void> {
  if (!/^[\w-]{1,100}$/.test(tenantId)) return;
  const legacy = readConfig();
  const current = readAudioConfig();
  const original = `voz/${tenantId}/`;
  const folders = [[current, voiceTenantFolder(tenantId)], [current, original], [legacy, original]] as const;
  await Promise.all(folders.map(async ([config, path]) => {
    if (!config) return;
    try {
      const response = await fetch(`https://${config.host}/${encodeURIComponent(config.storageZone)}/${path}`, {
        method: "DELETE",
        headers: { AccessKey: config.accessKey },
        redirect: "error",
        signal: AbortSignal.timeout(20_000),
      });
      await response.body?.cancel();
      if (!response.ok && response.status !== 404) {
        logProtectedFailure("[bunny] falha ao remover originais de áudio da conta excluída", response.status);
        return;
      }
      if (config === legacy) {
        for (const host of legacyAudioHosts()) await purgeBunnyUrl(`https://${host}/${path}`);
      }
    } catch {
      logProtectedFailure("[bunny] falha ao remover originais de áudio da conta excluída");
    }
  }));
}

/** Sobe um arquivo para `path` dentro da storage zone e devolve a URL pública (pull zone). */
export async function uploadToBunny(
  path: string,
  body: Buffer | Uint8Array,
  contentType: string,
): Promise<UploadResult> {
  const config = readConfig();
  if (!config) return { ok: false, error: "CDN não configurada" };
  const target = safePath(path);
  if (!target) return { ok: false, error: "Caminho de arquivo inválido" };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60_000);

  try {
    const response = await fetch(`https://${config.host}/${config.storageZone}/${target}`, {
      method: "PUT",
      headers: { AccessKey: config.accessKey, "Content-Type": contentType },
      body: body as BodyInit,
      signal: controller.signal,
    });

    if (!response.ok) {
      return { ok: false, error: `Falha ao enviar para a CDN (${response.status})` };
    }

    const url = `https://${config.pullZone}/${target}`;
    // Sem isso, sobrescrever um arquivo existente (ex.: widget.js ao salvar
    // personalização) não aparece pro visitante até o cache de 30 dias vencer.
    await purgeBunnyUrl(url);
    return { ok: true, url };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return { ok: false, error: "Timeout ao enviar para a CDN" };
    }
    return { ok: false, error: "Erro ao enviar para a CDN" };
  } finally {
    clearTimeout(timeout);
  }
}

/** Remove um arquivo da storage zone. Silencioso: falha de limpeza não deve travar o fluxo principal. */
export async function deleteFromBunny(path: string): Promise<void> {
  const config = readConfig();
  if (!config) return;
  const target = safePath(decoded(path));
  if (!target) return;

  try {
    const response = await fetch(`https://${config.host}/${config.storageZone}/${target}`, {
      method: "DELETE",
      headers: { AccessKey: config.accessKey },
    });
    await response.body?.cancel().catch(() => {});
    if (!response.ok && response.status !== 404) logProtectedFailure("[bunny] falha ao remover arquivo", response.status);
  } catch {
    logProtectedFailure("[bunny] falha ao remover arquivo");
  }
}

/**
 * Purga uma URL pública do cache da Pull Zone. Necessário porque a Bunny serve
 * tudo com `Cache-Control: public, max-age=2592000` (30 dias) por padrão e
 * ignora qualquer Cache-Control mandado no upload — sem purge, reenviar um
 * arquivo (ex.: widget.js após salvar personalização) não muda o que o
 * visitante recebe até o cache vencer sozinho.
 *
 * Usa a API Key de CONTA (Bunny → ícone do perfil → Account Settings → API),
 * diferente da AccessKey da storage zone. Sem ela configurada, é um no-op —
 * silencioso de propósito, igual deleteFromBunny.
 */
export async function purgeBunnyUrl(url: string): Promise<void> {
  await purgeUrl(url);
}

async function purgeUrl(url: string): Promise<boolean> {
  const apiKey = process.env.BUNNY_API_KEY;
  if (!apiKey) return false;

  try {
    const response = await fetch(`https://api.bunny.net/purge?url=${encodeURIComponent(url)}`, {
      method: "POST",
      headers: { AccessKey: apiKey },
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) {
      logProtectedFailure("[bunny] falha ao purgar cache", response.status);
    }
    await response.body?.cancel().catch(() => {});
    return response.ok;
  } catch {
    logProtectedFailure("[bunny] falha ao purgar cache");
    return false;
  }
}

function legacyAudioHosts() {
  const primary = process.env.BUNNY_PULL_ZONE;
  const aliases = process.env.BUNNY_AUDIO_LEGACY_DOMAINS?.split(",").map((domain) => domain.trim()) ?? [];
  if (!primary) return [];
  const domains = [...new Set([primary, ...aliases.filter(Boolean)])];
  if (domains.some((host) => !/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(host))) return [];
  return domains;
}

function legacyAudioUrls(path: string) {
  if (!/^voz\/[\w-]+\/[\w-]+\/[\w-]+\.(?:m4a|mp3|wav|webm|ogg)$/.test(path)) return [];
  return legacyAudioHosts().map((host) => `https://${host}/${path}`);
}

/** Prova de bloqueio sem credenciais e sem seguir um redirecionamento para a mídia. */
export async function isLegacyAudioBlocked(path: string) {
  const urls = legacyAudioUrls(path);
  if (!urls.length) return false;
  for (const url of urls) {
    const response = await fetch(url, {
      cache: "no-store", credentials: "omit", redirect: "manual", signal: AbortSignal.timeout(20_000),
    });
    await response.body?.cancel().catch(() => {});
    if (response.status !== 403 && response.status !== 404) return false;
  }
  return true;
}

/** Retorna sucesso apenas depois de confirmar ausência na origem e, no legado, na CDN. */
export async function removeBunnyAudio(path: string, zone: "private" | "legacy"): Promise<boolean> {
  const config = zone === "private" ? readAudioConfig() : readConfig();
  const target = safePath(path);
  if (!config || !target || !/^voz(?:-v2)?\/[\w-]+\/[\w-]+\/[\w-]+\.(?:m4a|mp3|wav|webm|ogg)$/.test(path)) return false;
  const urls = zone === "legacy" ? legacyAudioUrls(path) : [];
  if (zone === "legacy" && (!urls.length || !process.env.BUNNY_API_KEY)) return false;
  try {
    const deleted = await fetch(`https://${config.host}/${encodeURIComponent(config.storageZone)}/${target}`, {
      method: "DELETE", headers: { AccessKey: config.accessKey }, redirect: "error", signal: AbortSignal.timeout(20_000),
    });
    await deleted.body?.cancel().catch(() => {});
    if (!deleted.ok && deleted.status !== 404) return false;
    const check = await readBunnyAudio(path, zone, null, AbortSignal.timeout(20_000));
    await check?.body?.cancel().catch(() => {});
    if (check?.status !== 404) return false;
    if (zone === "private") return true;
    for (const url of urls) {
      if (!await purgeUrl(url)) return false;
    }
    return await isLegacyAudioBlocked(path);
  } catch {
    return false;
  }
}
