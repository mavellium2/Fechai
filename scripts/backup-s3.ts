import { devNull } from "node:os";

type BackupS3Scope = "BACKUP" | "RECOVERY";
export type BackupStorage = {
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  endpoint?: string;
};

function requiredEnvironment(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Variável obrigatória para o armazenamento de backup: ${name}.`);
  return value;
}

export function backupStorageConfiguration(scope: BackupS3Scope): BackupStorage {
  const prefix = `${scope}_S3`;
  const bucket = requiredEnvironment(`${prefix}_BUCKET`);
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket) || bucket.includes("..")) {
    throw new Error(`${prefix}_BUCKET precisa ser o nome do bucket.`);
  }
  const region = requiredEnvironment(`${prefix}_REGION`);
  if (!/^[a-z0-9-]{1,64}$/.test(region)) throw new Error(`${prefix}_REGION inválida.`);

  const endpoint = process.env[`${prefix}_ENDPOINT`]?.trim() || undefined;
  if (endpoint) {
    const url = URL.parse(endpoint);
    if (!url || url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
      throw new Error(`${prefix}_ENDPOINT precisa ser uma URL HTTPS sem credenciais, consulta ou fragmento.`);
    }
  }

  return {
    bucket, region, endpoint,
    accessKeyId: requiredEnvironment(`${prefix}_ACCESS_KEY_ID`),
    secretAccessKey: requiredEnvironment(`${prefix}_SECRET_ACCESS_KEY`),
    sessionToken: process.env[`${prefix}_SESSION_TOKEN`]?.trim() || undefined,
  };
}

export function backupStorageEnvironment(storage: BackupStorage): NodeJS.ProcessEnv {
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
