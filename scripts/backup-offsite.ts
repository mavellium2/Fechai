import { spawn } from "node:child_process";
import { bunnyBackupConfiguration, expireBunnyBackups, isBunnyBackupSelected, uploadBunnyBackup } from "./backup-bunny";
import { BACKUP_OBJECTS, verifyEncryptedBackupFiles, type BackupFiles } from "./backup-integrity";
import { backupStorageConfiguration, backupStorageEnvironment, type BackupStorage } from "./backup-s3";

const PREFIX = "fechai";
const TIERS = ["manual", "daily", "weekly", "monthly"] as const;
const UPLOAD_TIMEOUT_MS = 45 * 60_000;
type Tier = typeof TIERS[number];
type UploadArguments = [tier: Tier, cycleId: string, filename: string, object: string];

/** Confere somente a configuração. A credencial é usada no envio. */
export function requireBackupStorageConfiguration(): void {
  if (isBunnyBackupSelected()) bunnyBackupConfiguration();
  else backupStorageConfiguration("BACKUP");
}

/** No S3 a expiração é do lifecycle do bucket. */
export async function expireExternalBackups(tiers: readonly Tier[]): Promise<void> {
  if (isBunnyBackupSelected()) await expireBunnyBackups(tiers);
}

function storageUploader() {
  if (isBunnyBackupSelected()) {
    const storage = bunnyBackupConfiguration();
    return (...file: UploadArguments) => uploadBunnyBackup(storage, ...file);
  }
  const storage = backupStorageConfiguration("BACKUP");
  return (...file: UploadArguments) => uploadFile(storage, ...file);
}

function uploadFile(storage: BackupStorage, tier: Tier, cycleId: string, filename: string, object: string) {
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
      env: backupStorageEnvironment(storage),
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

export async function uploadBackupCycle(
  cycle: { id: string; files: BackupFiles },
  tiers: readonly Tier[],
): Promise<void> {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,159}$/.test(cycle.id)) throw new Error("Identificador de backup inválido.");
  if (!tiers.length || tiers.some((tier) => !TIERS.includes(tier))) throw new Error("Categoria de backup inválida.");
  const upload = storageUploader();
  const { files } = await verifyEncryptedBackupFiles(cycle.files, cycle.id);

  for (const tier of new Set(tiers)) {
    await upload(tier, cycle.id, files.app, BACKUP_OBJECTS.app);
    await upload(tier, cycle.id, files.evolution, BACKUP_OBJECTS.evolution);
    await upload(tier, cycle.id, files.manifest, BACKUP_OBJECTS.manifest);
  }
}
