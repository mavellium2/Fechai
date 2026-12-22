import { createHash } from "node:crypto";
import { mkdtemp, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const aws = vi.hoisted(() => ({ execFile: vi.fn() }));
vi.mock("node:child_process", () => aws);

import { createEncryptStream } from "../scripts/backup-crypto";
import { BACKUP_OBJECTS } from "../scripts/backup-integrity";
import { downloadLatestRecoverySet, verifyRecoverySet } from "../scripts/recovery-set";

const KEY = "chave-sintetica-de-teste-com-tamanho-suficiente";
const PREFIX = "fechai/daily/";
const DATE = "2026-12-08T02:00:00.000Z";
let directory: string;

function cycleId(date: string) {
  return `fechai-daily-${date.replace(/[:.]/g, "-")}-c1c04958-9ef1-4dcc-8cbe-db4110ffe85a`;
}

function encrypt(value: string) {
  return buffer(Readable.from([value]).pipe(createEncryptStream()));
}

function describeDump(file: string, contents: Buffer) {
  return { file, bytes: contents.length, sha256: createHash("sha256").update(contents).digest("hex") };
}

async function fixture(date: string, manifestDate = date) {
  const id = cycleId(date);
  const [app, evolution] = await Promise.all([encrypt("fechai sintético"), encrypt("evolution sintética")]);
  const manifest = await encrypt(JSON.stringify({
    version: 1, id, createdAt: manifestDate, dumps: {
      app: describeDump(BACKUP_OBJECTS.app, app),
      evolution: describeDump(BACKUP_OBJECTS.evolution, evolution),
    },
  }));
  return {
    id,
    contents: {
      [BACKUP_OBJECTS.app]: app, [BACKUP_OBJECTS.evolution]: evolution, [BACKUP_OBJECTS.manifest]: manifest,
    } as Record<string, Buffer>,
  };
}

async function writeFixture(contents: Record<string, Buffer>) {
  await Promise.all(Object.entries(contents).map(([name, payload]) => writeFile(join(directory, name), payload)));
}

function byOption(args: string[], option: string) {
  return args[args.indexOf(option) + 1];
}

function manifestObject(id: string, size: number) {
  return { Key: `${PREFIX}${id}/${BACKUP_OBJECTS.manifest}`, Size: size };
}

type CliCallback = (error: Error | null, output?: string) => void;

beforeEach(async () => {
  vi.stubEnv("BACKUP_ENCRYPTION_KEY", KEY);
  vi.stubEnv("RECOVERY_S3_BUCKET", "restore-sintetico");
  vi.stubEnv("RECOVERY_S3_REGION", "sa-east-1");
  vi.stubEnv("RECOVERY_S3_ACCESS_KEY_ID", "recuperacao-sintetico");
  vi.stubEnv("RECOVERY_S3_SECRET_ACCESS_KEY", "segredo-sintetico");
  vi.stubEnv("RECOVERY_S3_ENDPOINT", undefined);
  vi.stubEnv("RECOVERY_S3_SESSION_TOKEN", undefined);
  vi.stubEnv("BACKUP_S3_ACCESS_KEY_ID", "escrita-sintetico");
  aws.execFile.mockReset();
  directory = await mkdtemp(join(tmpdir(), "fechai-recovery-test-"));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(Object.values(BACKUP_OBJECTS).map((file) => unlink(join(directory, file)).catch(() => {})));
  await rmdir(directory);
});

describe("conjunto para o ensaio de recuperação", () => {
  it("confere os dois hashes, autentica o manifesto e retorna o instante do ciclo", async () => {
    const { id, contents } = await fixture(DATE);
    await writeFixture(contents);
    await expect(verifyRecoverySet(directory)).resolves.toEqual({
      id, createdAt: new Date(DATE),
      files: Object.fromEntries(Object.entries(BACKUP_OBJECTS).map(([key, name]) => [key, join(directory, name)])),
    });
    const original = contents[BACKUP_OBJECTS.app];
    const changed = Buffer.from(original);
    changed[0] ^= 255;
    await writeFile(join(directory, BACKUP_OBJECTS.app), changed);
    await expect(verifyRecoverySet(directory)).rejects.toThrow("não corresponde ao manifesto");
  });

  it("recusa data divergente e chave incorreta", async () => {
    const { contents } = await fixture(DATE, "2026-12-07T02:00:00.000Z");
    await writeFixture(contents);
    await expect(verifyRecoverySet(directory)).rejects.toThrow("data do manifesto cifrado");
    vi.stubEnv("BACKUP_ENCRYPTION_KEY", "outra-chave-sintetica-de-teste-bem-longa");
    await expect(verifyRecoverySet(directory)).rejects.toThrow("manifesto cifrado não pôde ser autenticado");
  });

  it("lista todas as páginas e baixa exclusivamente o ciclo mais recente com manifesto", async () => {
    const { id, contents } = await fixture(DATE);
    const manifest = contents[BACKUP_OBJECTS.manifest];
    aws.execFile.mockImplementation((_command: string, args: string[], _options: unknown, done: CliCallback) => {
      if (args.includes("list-objects-v2")) {
        const page = args.includes("--continuation-token=token-pagina")
          ? { IsTruncated: false, Contents: [manifestObject(id, manifest.length)] }
          : { IsTruncated: true, NextContinuationToken: "token-pagina", Contents: [
            manifestObject(cycleId("2026-12-07T02:00:00.000Z"), manifest.length),
            { Key: `${PREFIX}${cycleId("2026-12-09T02:00:00.000Z")}/app.sql.gz.enc`, Size: 101 },
          ] };
        done(null, JSON.stringify(page));
        return;
      }
      const key = byOption(args, "--key");
      const name = key.slice(key.lastIndexOf("/") + 1);
      const bytes = contents[name];
      void writeFile(args[args.indexOf("--range") + 2], bytes).then(() => done(null, "{}"), done);
    });

    await downloadLatestRecoverySet(directory);
    expect(await verifyRecoverySet(directory)).toMatchObject({ id, createdAt: new Date(DATE) });
    expect(aws.execFile.mock.calls.map(([, args]) => args[1])).toEqual([
      "list-objects-v2", "list-objects-v2", "get-object", "get-object", "get-object",
    ]);
    expect(aws.execFile.mock.calls.slice(2).map(([, args]) => byOption(args, "--key"))).toEqual([
      BACKUP_OBJECTS.manifest, BACKUP_OBJECTS.app, BACKUP_OBJECTS.evolution,
    ].map((name) => `${PREFIX}${id}/${name}`));
    expect(aws.execFile.mock.calls[0][2].env).toMatchObject({
      AWS_ACCESS_KEY_ID: "recuperacao-sintetico", AWS_SECRET_ACCESS_KEY: "segredo-sintetico",
    });
    expect(aws.execFile.mock.calls[0][2].env).not.toHaveProperty("BACKUP_ENCRYPTION_KEY");
  });

  it("recusa manifesto inválido em vez de tentar baixar dumps ou expor o conteúdo remoto", async () => {
    const corrupt = Buffer.alloc(48, 9);
    aws.execFile.mockImplementation((_command: string, args: string[], _options: unknown, done: CliCallback) => {
      if (args.includes("list-objects-v2")) {
        done(null, JSON.stringify({ IsTruncated: false, Contents: [manifestObject(cycleId(DATE), corrupt.length)] }));
        return;
      }
      void writeFile(args[args.indexOf("--range") + 2], corrupt).then(() => done(null, "{}"), done);
    });
    await expect(downloadLatestRecoverySet(directory)).rejects.toThrow("manifesto cifrado não pôde ser autenticado");
    expect(aws.execFile).toHaveBeenCalledTimes(2);
  });

  it("exige um diretório vazio e uma credencial explícita de recuperação", async () => {
    vi.stubEnv("RECOVERY_S3_ACCESS_KEY_ID", "");
    await expect(downloadLatestRecoverySet(directory)).rejects.toThrow("RECOVERY_S3_ACCESS_KEY_ID");
    await writeFile(join(directory, BACKUP_OBJECTS.manifest), "sintético");
    await expect(downloadLatestRecoverySet(directory)).rejects.toThrow("diretório vazio");
    expect(await readFile(join(directory, BACKUP_OBJECTS.manifest), "utf8")).toBe("sintético");
    expect(aws.execFile).not.toHaveBeenCalled();
  });
});
