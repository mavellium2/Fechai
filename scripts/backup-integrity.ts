import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { z } from "zod";
import { decryptBackup } from "./backup-crypto";

export const BACKUP_OBJECTS = {
  app: "app.sql.gz.enc",
  evolution: "evolution.sql.gz.enc",
  manifest: "manifest.json.enc",
} as const;
export const MANIFEST_MAX_BYTES = 16 * 1024;
// Envelope AES-GCM: IV de 12 bytes e tag de 16 bytes.
export const ENCRYPTED_ENVELOPE_BYTES = 28;
export type BackupFiles = Record<keyof typeof BACKUP_OBJECTS, string>;

const dumpSummary = z.object({
  file: z.string(),
  bytes: z.number().int().positive(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});
const manifestSchema = z.object({
  version: z.literal(1),
  id: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,159}$/),
  createdAt: z.string().optional(),
  dumps: z.object({ app: dumpSummary, evolution: dumpSummary }),
});

async function encryptedFile(value: string, object: string) {
  const filename = resolve(value);
  if (basename(filename) !== object) throw new Error(`O arquivo externo esperado é ${object}.`);
  const item = await lstat(filename).catch(() => null);
  if (!item?.isFile() || item.size <= ENCRYPTED_ENVELOPE_BYTES) {
    throw new Error(`Arquivo cifrado ausente ou incompleto: ${object}.`);
  }
  return { filename, bytes: item.size };
}

export async function readBackupManifest(filename: string, expectedId?: string) {
  try {
    const manifest = await encryptedFile(filename, BACKUP_OBJECTS.manifest);
    if (manifest.bytes > MANIFEST_MAX_BYTES) throw new Error();
    const payload = Buffer.alloc(manifest.bytes + 1);
    const handle = await open(manifest.filename, "r");
    let size = 0;
    try {
      while (size < payload.length) {
        const result = await handle.read(payload, size, payload.length - size, size);
        if (result.bytesRead === 0) break;
        size += result.bytesRead;
      }
    } finally {
      await handle.close();
    }
    if (size !== manifest.bytes) throw new Error();
    const decoded = decryptBackup(payload.subarray(0, size)).toString("utf8");
    const value = manifestSchema.parse(JSON.parse(decoded));
    if (expectedId !== undefined && value.id !== expectedId) throw new Error();
    return value;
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

export async function verifyEncryptedBackupFiles(files: BackupFiles, expectedId?: string) {
  const [app, evolution, manifest] = await Promise.all([
    encryptedFile(files.app, BACKUP_OBJECTS.app),
    encryptedFile(files.evolution, BACKUP_OBJECTS.evolution),
    readBackupManifest(files.manifest, expectedId),
  ]);
  await Promise.all([
    verifyDump(app, manifest.dumps.app, BACKUP_OBJECTS.app),
    verifyDump(evolution, manifest.dumps.evolution, BACKUP_OBJECTS.evolution),
  ]);
  return { manifest, files: { app: app.filename, evolution: evolution.filename, manifest: resolve(files.manifest) } };
}
