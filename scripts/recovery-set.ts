import { execFile } from "node:child_process";
import { lstat, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  BACKUP_OBJECTS, ENCRYPTED_ENVELOPE_BYTES, MANIFEST_MAX_BYTES,
  readBackupManifest, verifyEncryptedBackupFiles,
} from "./backup-integrity";
import { backupStorageConfiguration, backupStorageEnvironment, type BackupStorage } from "./backup-s3";

const DAILY_PREFIX = "fechai/daily/";
const CYCLE_ID = /^fechai-(?:manual|daily|weekly|monthly)-(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z)-[a-f0-9-]{36}$/;
const MANIFEST_SUFFIX = `/${BACKUP_OBJECTS.manifest}`;
const LIST_PAGE_LIMIT = 32;
const LIST_TIMEOUT_MS = 60_000;
const DOWNLOAD_TIMEOUT_MS = 45 * 60_000;

function recoveryFiles(directory: string) {
  const root = resolve(directory);
  return {
    app: join(root, BACKUP_OBJECTS.app),
    evolution: join(root, BACKUP_OBJECTS.evolution),
    manifest: join(root, BACKUP_OBJECTS.manifest),
  };
}

function cycleDate(id: string) {
  const raw = CYCLE_ID.exec(id)?.[1];
  if (!raw) return null;
  const date = new Date(raw.replace(/T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z$/, "T$1:$2:$3.$4Z"));
  if (!Number.isFinite(date.getTime()) || date.toISOString().replace(/[:.]/g, "-") !== raw) return null;
  return date;
}

function manifestDate(id: string, createdAt?: string) {
  const date = cycleDate(id);
  if (!date || date.toISOString() !== createdAt) {
    throw new Error("A data do manifesto cifrado não corresponde ao identificador do ciclo.");
  }
  return date;
}

export async function verifyRecoverySet(directory: string) {
  const { manifest, files } = await verifyEncryptedBackupFiles(recoveryFiles(directory));
  return { id: manifest.id, createdAt: manifestDate(manifest.id, manifest.createdAt), files };
}

function readS3(storage: BackupStorage, args: string[], timeout: number) {
  const argsWithOptions = [
    "s3api", ...args, "--bucket", storage.bucket, "--region", storage.region, "--output", "json", "--no-cli-pager",
    "--cli-connect-timeout", "10", "--cli-read-timeout", "45",
  ];
  if (storage.endpoint) argsWithOptions.push("--endpoint-url", storage.endpoint);
  return new Promise<string>((success, failure) => {
    execFile("aws", argsWithOptions, {
      env: backupStorageEnvironment(storage), windowsHide: true,
      encoding: "utf8", timeout, maxBuffer: 2 * 1024 * 1024,
    }, (error, stdout) => {
      if (error) failure(new Error("Falha ao consultar o armazenamento externo com a credencial de recuperação."));
      else success(stdout);
    });
  });
}

type Summary = { id: string; key: string; bytes: number };
type ListingPage = { Contents?: { Key?: string; Size?: number }[]; IsTruncated?: boolean; NextContinuationToken?: string };

function parseListing(raw: string): ListingPage {
  try {
    const page = JSON.parse(raw) as ListingPage;
    if (typeof page?.IsTruncated === "boolean" && (page.Contents === undefined || Array.isArray(page.Contents))) return page;
  } catch {
    // Não inclua objetos nem o retorno do provedor na mensagem.
  }
  throw new Error("Resposta de listagem inesperada do armazenamento externo.");
}

async function latestManifest(storage: BackupStorage): Promise<Summary> {
  const seenTokens = new Set<string>();
  let latest: Summary | undefined;
  let token: string | undefined;
  for (let page = 0; page < LIST_PAGE_LIMIT; page += 1) {
    const args = ["list-objects-v2", "--prefix", DAILY_PREFIX, "--max-keys", "1000", "--no-paginate"];
    if (token) args.push(`--continuation-token=${token}`);
    const listing = parseListing(await readS3(storage, args, LIST_TIMEOUT_MS));
    for (const item of listing.Contents ?? []) {
      const key = item?.Key;
      if (typeof key !== "string" || !key.startsWith(DAILY_PREFIX) || !key.endsWith(MANIFEST_SUFFIX)) continue;
      const id = key.slice(DAILY_PREFIX.length, -MANIFEST_SUFFIX.length);
      const bytes = item.Size;
      if (!id.startsWith("fechai-daily-") || !cycleDate(id) || typeof bytes !== "number" || !Number.isSafeInteger(bytes)) continue;
      if (!latest || id > latest.id) latest = { id, key, bytes };
    }
    if (!listing.IsTruncated) {
      if (!latest) throw new Error("Nenhum manifesto diário de backup encontrado no armazenamento externo.");
      return latest;
    }
    token = listing.NextContinuationToken;
    if (typeof token !== "string" || token.length < 1 || token.length > 8192 || seenTokens.has(token)) {
      throw new Error("Não foi possível continuar a listagem do armazenamento externo.");
    }
    seenTokens.add(token);
  }
  throw new Error("A listagem de backups ultrapassou o limite do ensaio de restauração.");
}

async function downloadObject(storage: BackupStorage, key: string, filename: string, bytes: number) {
  if (!Number.isSafeInteger(bytes) || bytes <= ENCRYPTED_ENVELOPE_BYTES) {
    throw new Error("O conjunto remoto informa um tamanho inválido para arquivo cifrado.");
  }
  await readS3(storage, ["get-object", "--key", key, "--range", `bytes=0-${bytes - 1}`, filename], DOWNLOAD_TIMEOUT_MS);
  const item = await lstat(filename).catch(() => null);
  if (!item?.isFile() || item.size !== bytes) {
    throw new Error("O arquivo cifrado baixado tem tamanho diferente do esperado.");
  }
}

/** Localiza o último manifesto publicado pelo ciclo diário. Nenhum comando altera o bucket. */
export async function downloadLatestRecoverySet(directory: string): Promise<void> {
  const root = resolve(directory);
  if (!(await lstat(root).catch(() => null))?.isDirectory() || (await readdir(root)).length > 0) {
    throw new Error("Use um diretório vazio para receber o backup externo.");
  }
  const storage = backupStorageConfiguration("RECOVERY");
  const latest = await latestManifest(storage);
  if (latest.bytes > MANIFEST_MAX_BYTES) throw new Error("O manifesto remoto excede o tamanho esperado.");
  const files = recoveryFiles(root);
  await downloadObject(storage, latest.key, files.manifest, latest.bytes);
  const manifest = await readBackupManifest(files.manifest, latest.id);
  manifestDate(manifest.id, manifest.createdAt);
  const base = `${DAILY_PREFIX}${latest.id}/`;
  await downloadObject(storage, base + BACKUP_OBJECTS.app, files.app, manifest.dumps.app.bytes);
  await downloadObject(storage, base + BACKUP_OBJECTS.evolution, files.evolution, manifest.dumps.evolution.bytes);
}
