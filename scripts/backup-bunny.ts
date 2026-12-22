import { createHash } from "node:crypto";
import { createReadStream, openAsBlob } from "node:fs";
import lifecycle from "../deploy/fechai-backup-lifecycle.json";

/**
 * Backup em uma Storage Zone da Bunny, pela API HTTP de Storage.
 *
 * A zona é só do backup: sem Pull Zone e diferente das zonas de mídia e áudio.
 * A Bunny não expira objetos sozinha, então `expireBunnyBackups` aplica aqui os
 * mesmos prazos do lifecycle do S3.
 */
const PREFIX = "fechai";
const HOST = /^(?:[a-z]{2,4}\.)?storage\.bunnycdn\.com$/;
const ZONE = /^[a-z0-9][a-z0-9-]{1,62}$/;
const CYCLE_ID = /^fechai-(?:manual|daily|weekly|monthly)-(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z-[a-f0-9-]{36}$/;
const UPLOAD_TIMEOUT_MS = 45 * 60_000;
const REQUEST_TIMEOUT_MS = 60_000;
const DAY_MS = 24 * 60 * 60_000;
/** Mesmo vencidas, as mais novas ficam: se o backup parar por meses, a volta não apaga o que restou. */
const ALWAYS_KEEP = 3;

type BunnyStorage = { host: string; zone: string; accessKey: string };

export function isBunnyBackupSelected(): boolean {
  return Boolean(process.env.BACKUP_BUNNY_STORAGE_ZONE?.trim());
}

export function bunnyBackupConfiguration(): BunnyStorage {
  const host = process.env.BACKUP_BUNNY_HOST?.trim() ?? "";
  const zone = process.env.BACKUP_BUNNY_STORAGE_ZONE?.trim() ?? "";
  const accessKey = process.env.BACKUP_BUNNY_ACCESS_KEY?.trim() ?? "";
  if (process.env.BACKUP_S3_BUCKET?.trim()) throw new Error("Escolha um único destino de backup: BACKUP_BUNNY_* ou BACKUP_S3_*.");
  if (!HOST.test(host)) throw new Error("BACKUP_BUNNY_HOST precisa ser o host de storage da Bunny.");
  if (!ZONE.test(zone)) throw new Error("BACKUP_BUNNY_STORAGE_ZONE inválida.");
  if (!accessKey) throw new Error("Variável obrigatória para o armazenamento de backup: BACKUP_BUNNY_ACCESS_KEY.");
  const shared = [process.env.BUNNY_STORAGE_ZONE, process.env.BUNNY_AUDIO_STORAGE_ZONE];
  if (shared.some((other) => other?.trim().toLowerCase() === zone)) {
    throw new Error("O backup precisa de uma Storage Zone própria, separada de mídia e áudio.");
  }
  return { host, zone, accessKey };
}

function request(storage: BunnyStorage, path: string, init: RequestInit, timeout = REQUEST_TIMEOUT_MS) {
  return fetch(`https://${storage.host}/${storage.zone}/${PREFIX}/${path}`, {
    ...init,
    headers: { ...init.headers, AccessKey: storage.accessKey },
    redirect: "error",
    signal: AbortSignal.timeout(timeout),
  });
}

async function sha256(filename: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(filename)) hash.update(chunk);
  return hash.digest("hex").toUpperCase();
}

export async function uploadBunnyBackup(storage: BunnyStorage, tier: string, cycleId: string, filename: string, object: string) {
  // A Bunny recusa o envio quando o conteúdo recebido não bate com o Checksum.
  const headers = { "Content-Type": "application/octet-stream", Checksum: await sha256(filename) };
  const response = await request(storage, `${tier}/${cycleId}/${object}`, {
    method: "PUT", headers, body: await openAsBlob(filename),
  }, UPLOAD_TIMEOUT_MS).catch(() => null);
  await response?.body?.cancel().catch(() => {});
  if (response?.status !== 201) throw new Error(`Armazenamento externo recusou o objeto ${object} do backup ${tier}.`);
}

function cycleTime(id: string): number | null {
  const match = CYCLE_ID.exec(id);
  if (!match) return null;
  const time = Date.parse(`${match[1]}T${match[2]}:${match[3]}:${match[4]}.${match[5]}Z`);
  return Number.isFinite(time) ? time : null;
}

/** Só considera pastas com nome de ciclo. Qualquer outro objeto da zona fica como está. */
export function expiredCycles(names: string[], days: number, now: number): string[] {
  return names
    .flatMap((name) => {
      const time = cycleTime(name);
      return time === null ? [] : [{ name, time }];
    })
    .sort((left, right) => right.time - left.time)
    .slice(ALWAYS_KEEP)
    .filter(({ time }) => now - time > days * DAY_MS)
    .map(({ name }) => name);
}

async function listCycles(storage: BunnyStorage, tier: string): Promise<string[]> {
  const response = await request(storage, `${tier}/`, { headers: { Accept: "application/json" } });
  const entries: unknown = response.ok ? await response.json() : null;
  if (!Array.isArray(entries)) throw new Error("Não foi possível listar os backups externos.");
  return entries.flatMap((entry: { ObjectName?: unknown; IsDirectory?: unknown } | null) =>
    entry?.IsDirectory === true && typeof entry.ObjectName === "string" ? [entry.ObjectName] : []);
}

export async function expireBunnyBackups(tiers: readonly string[], now = Date.now()): Promise<void> {
  const storage = bunnyBackupConfiguration();
  for (const tier of new Set(tiers)) {
    const days = lifecycle.Rules.find((rule) => rule.Filter.Prefix === `${PREFIX}/${tier}/`)?.Expiration?.Days;
    if (!days) throw new Error(`Prazo de retenção ausente para o backup ${tier}.`);
    for (const id of expiredCycles(await listCycles(storage, tier), days, now)) {
      const response = await request(storage, `${tier}/${id}/`, { method: "DELETE" });
      await response.body?.cancel().catch(() => {});
      if (!response.ok && response.status !== 404) throw new Error(`Não foi possível expirar um backup ${tier} externo.`);
    }
  }
}
