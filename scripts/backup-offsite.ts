import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readFile } from "node:fs/promises";
import { devNull } from "node:os";
import { basename, resolve } from "node:path";
import { z } from "zod";
import { decryptBackup } from "./backup-crypto";

const PREFIX = "fechai";
const TIERS = ["manual", "daily", "weekly", "monthly"] as const;
const UPLOAD_TIMEOUT_MS = 45 * 60_000;
// O envelope AES-GCM da aplicação tem IV de 12 bytes e tag de 16 bytes.
const ENVELOPE_BYTES = 28;
const MANIFEST_MAX_BYTES = 16 * 1024;
const OBJECTS = {
  app: "app.sql.gz.enc",
  evolution: "evolution.sql.gz.enc",
  manifest: "manifest.json.enc",
} as const;

type Tier = typeof TIERS[number];
type BackupFiles = Record<keyof typeof OBJECTS, string>;
type Storage = {
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  endpoint?: string;
};

const dumpSummary = z.object({
  file: z.string(),
  bytes: z.number().int().positive(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});
const manifestSchema = z.object({
  version: z.literal(1),
  id: z.string(),
  dumps: z.object({ app: dumpSummary, evolution: dumpSummary }),
});

function requiredEnvironment(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Variável obrigatória para o armazenamento de backup: ${name}.`);
  return value;
}

function storageConfiguration(): Storage {
  const bucket = requiredEnvironment("BACKUP_S3_BUCKET");
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket) || bucket.includes("..")) {
    throw new Error("BACKUP_S3_BUCKET precisa ser o nome do bucket.");
  }
  const region = requiredEnvironment("BACKUP_S3_REGION");
  if (!/^[a-z0-9-]{1,64}$/.test(region)) throw new Error("BACKUP_S3_REGION inválida.");

  const endpoint = process.env.BACKUP_S3_ENDPOINT?.trim() || undefined;
  if (endpoint) {
    const url = URL.parse(endpoint);
    if (!url || url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
      throw new Error("BACKUP_S3_ENDPOINT precisa ser uma URL HTTPS sem credenciais, consulta ou fragmento.");
    }
  }

  return {
    bucket, region, endpoint,
    accessKeyId: requiredEnvironment("BACKUP_S3_ACCESS_KEY_ID"),
    secretAccessKey: requiredEnvironment("BACKUP_S3_SECRET_ACCESS_KEY"),
    sessionToken: process.env.BACKUP_S3_SESSION_TOKEN?.trim() || undefined,
  };
}

/** Confere somente a configuração. A credencial é usada no envio. */
export function requireBackupStorageConfiguration(): void {
  storageConfiguration();
}

function uploadEnvironment(storage: Storage): NodeJS.ProcessEnv {
  return {
    NODE_ENV: process.env.NODE_ENV,
    PATH: process.env.PATH ?? process.env.Path,
    SystemRoot: process.env.SystemRoot,
    TEMP: process.env.TEMP,
    TMP: process.env.TMP,
    AWS_ACCESS_KEY_ID: storage.accessKeyId,
    AWS_SECRET_ACCESS_KEY: storage.secretAccessKey,
    AWS_SESSION_TOKEN: storage.sessionToken,
    AWS_CONFIG_FILE: devNull,
    AWS_SHARED_CREDENTIALS_FILE: devNull,
    AWS_EC2_METADATA_DISABLED: "true",
    AWS_MAX_ATTEMPTS: "3",
    AWS_RETRY_MODE: "standard",
    // Alguns serviços compatíveis não aceitam os checksums opcionais da CLI.
    AWS_REQUEST_CHECKSUM_CALCULATION: storage.endpoint ? "WHEN_REQUIRED" : undefined,
  };
}

function uploadFile(storage: Storage, tier: Tier, cycleId: string, filename: string, object: string) {
  const key = `s3://${storage.bucket}/${PREFIX}/${tier}/${cycleId}/${object}`;
  const signal = AbortSignal.timeout(UPLOAD_TIMEOUT_MS);
  return new Promise<void>((finish, fail) => {
    const args = [
      "s3", "cp", filename, key,
      "--region", storage.region, "--content-type", "application/octet-stream",
      "--no-progress", "--only-show-errors", "--no-cli-pager",
      "--cli-connect-timeout", "10", "--cli-read-timeout", "45",
    ];
    if (storage.endpoint) args.push("--endpoint-url", storage.endpoint);

    const child = spawn("aws", args, {
      env: uploadEnvironment(storage),
      signal,
      stdio: "ignore",
      windowsHide: true,
    });
    child.once("error", () => fail(new Error(signal.aborted
      ? `Envio do objeto ${object} para o backup ${tier} excedeu o prazo.`
      : "Não foi possível iniciar a AWS CLI para enviar o backup.")));
    child.once("close", (code) => {
      if (code === 0) finish();
      else fail(new Error(`Armazenamento externo recusou o objeto ${object} do backup ${tier}.`));
    });
  });
}

async function encryptedFile(value: string, object: string) {
  const filename = resolve(value);
  if (basename(filename) !== object) throw new Error(`O arquivo externo esperado é ${object}.`);
  const item = await lstat(filename).catch(() => null);
  if (!item?.isFile() || item.size <= ENVELOPE_BYTES) {
    throw new Error(`Arquivo cifrado ausente ou incompleto: ${object}.`);
  }
  return { filename, bytes: item.size };
}

async function authenticatedManifest(manifest: { filename: string; bytes: number }, id: string) {
  try {
    if (manifest.bytes > MANIFEST_MAX_BYTES) throw new Error();
    const decoded = decryptBackup(await readFile(manifest.filename)).toString("utf8");
    const value = manifestSchema.parse(JSON.parse(decoded));
    if (value.id !== id) throw new Error();
    return value.dumps;
  } catch {
    throw new Error("O manifesto cifrado não pôde ser autenticado para este ciclo de backup.");
  }
}

async function verifyDump(local: { filename: string; bytes: number }, expected: z.output<typeof dumpSummary>, object: string) {
  try {
    if (local.bytes !== expected.bytes || expected.file !== object) throw new Error();
    const sha256 = createHash("sha256");
    for await (const chunk of createReadStream(local.filename)) sha256.update(chunk);
    if (sha256.digest("hex") !== expected.sha256) throw new Error();
  } catch {
    throw new Error(`O arquivo ${object} não corresponde ao manifesto do backup.`);
  }
}

export async function uploadBackupCycle(
  cycle: { id: string; files: BackupFiles },
  tiers: readonly Tier[],
): Promise<void> {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,159}$/.test(cycle.id)) throw new Error("Identificador de backup inválido.");
  if (!tiers.length || tiers.some((tier) => !TIERS.includes(tier))) throw new Error("Categoria de backup inválida.");
  const storage = storageConfiguration();
  const [app, evolution, manifest] = await Promise.all([
    encryptedFile(cycle.files.app, OBJECTS.app),
    encryptedFile(cycle.files.evolution, OBJECTS.evolution),
    encryptedFile(cycle.files.manifest, OBJECTS.manifest),
  ]);
  const dumps = await authenticatedManifest(manifest, cycle.id);
  await Promise.all([
    verifyDump(app, dumps.app, OBJECTS.app),
    verifyDump(evolution, dumps.evolution, OBJECTS.evolution),
  ]);

  for (const tier of new Set(tiers)) {
    await uploadFile(storage, tier, cycle.id, app.filename, OBJECTS.app);
    await uploadFile(storage, tier, cycle.id, evolution.filename, OBJECTS.evolution);
    await uploadFile(storage, tier, cycle.id, manifest.filename, OBJECTS.manifest);
  }
}
