import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdtemp, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import lifecycle from "../deploy/fechai-backup-lifecycle.json";

const shell = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock("node:child_process", () => shell);

import { requireBackupStorageConfiguration, uploadBackupCycle } from "../scripts/backup-offsite";
import { createEncryptStream } from "../scripts/backup-crypto";

let directory: string;
let cycle: Parameters<typeof uploadBackupCycle>[0];

function exit(code: number): EventEmitter {
  const child = new EventEmitter();
  queueMicrotask(() => child.emit("close", code));
  return child;
}

function encrypt(value: string) {
  return buffer(Readable.from([value]).pipe(createEncryptStream()));
}

function describeDump(file: string, contents: Buffer) {
  return { file, bytes: contents.length, sha256: createHash("sha256").update(contents).digest("hex") };
}

beforeEach(async () => {
  shell.spawn.mockReset().mockImplementation(() => exit(0));
  vi.stubEnv("BACKUP_S3_BUCKET", "backup-sintetico");
  vi.stubEnv("BACKUP_S3_REGION", "us-east-1");
  vi.stubEnv("BACKUP_S3_ACCESS_KEY_ID", "id-sintetico");
  vi.stubEnv("BACKUP_S3_SECRET_ACCESS_KEY", "chave-sintetica");
  vi.stubEnv("BACKUP_S3_SESSION_TOKEN", undefined);
  vi.stubEnv("BACKUP_S3_ENDPOINT", undefined);
  vi.stubEnv("BACKUP_ENCRYPTION_KEY", "chave-de-backup-sintetica-com-32-caracteres");

  directory = await mkdtemp(join(tmpdir(), "fechai-upload-test-"));
  cycle = {
    id: "ciclo-1",
    files: {
      app: join(directory, "app.sql.gz.enc"),
      evolution: join(directory, "evolution.sql.gz.enc"),
      manifest: join(directory, "manifest.json.enc"),
    },
  };
  const [app, evolution] = await Promise.all([encrypt("Fechai sintético"), encrypt("Evolution sintética")]);
  const manifest = await encrypt(JSON.stringify({
    version: 1,
    id: cycle.id,
    dumps: {
      app: describeDump("app.sql.gz.enc", app),
      evolution: describeDump("evolution.sql.gz.enc", evolution),
    },
  }));
  await Promise.all([
    writeFile(cycle.files.app, app),
    writeFile(cycle.files.evolution, evolution),
    writeFile(cycle.files.manifest, manifest),
  ]);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(Object.values(cycle.files).map((file) => unlink(file).catch(() => {})));
  await rmdir(directory);
});

describe("envio de backups cifrados ao S3", () => {
  it("publica o manifesto depois dos dois dumps em cada categoria", async () => {
    await uploadBackupCycle(cycle, ["daily", "weekly", "weekly"]);

    const expected = ["app.sql.gz.enc", "evolution.sql.gz.enc", "manifest.json.enc"];
    expect(shell.spawn.mock.calls.map(([, args]) => args[3])).toEqual(
      ["daily", "weekly"].flatMap((tier) => expected.map((name) => `s3://backup-sintetico/fechai/${tier}/ciclo-1/${name}`)),
    );
    for (const [command, args, options] of shell.spawn.mock.calls) {
      expect(command).toBe("aws");
      expect(args.slice(0, 2)).toEqual(["s3", "cp"]);
      expect(args).toContain("--no-progress");
      expect(args).toContain("--only-show-errors");
      expect(args.join(" ")).not.toContain("chave-sintetica");
      expect(options.stdio).toBe("ignore");
      expect(options.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it("envia somente credenciais do storage na configuração padrão da AWS", async () => {
    vi.stubEnv("AWS_ACCESS_KEY_ID", "id-do-ambiente");
    vi.stubEnv("AWS_SESSION_TOKEN", "token-do-ambiente");
    vi.stubEnv("DATABASE_URL", "postgresql://banco-sintetico");
    await uploadBackupCycle(cycle, ["daily"]);

    expect(shell.spawn.mock.calls[0][2].env).toMatchObject({
      AWS_ACCESS_KEY_ID: "id-sintetico", AWS_SECRET_ACCESS_KEY: "chave-sintetica",
      AWS_SESSION_TOKEN: undefined, AWS_EC2_METADATA_DISABLED: "true",
    });
    expect(shell.spawn.mock.calls[0][2].env).not.toHaveProperty("DATABASE_URL");
  });

  it("aceita endpoint HTTPS alternativo e rejeita credenciais embutidas", async () => {
    vi.stubEnv("BACKUP_S3_ENDPOINT", "https://s3.exemplo.test");
    vi.stubEnv("BACKUP_S3_SESSION_TOKEN", "token-sintetico");
    await uploadBackupCycle(cycle, ["manual"]);
    expect(shell.spawn.mock.calls[0][1].slice(-2)).toEqual(["--endpoint-url", "https://s3.exemplo.test"]);
    expect(shell.spawn.mock.calls[0][2].env.AWS_SESSION_TOKEN).toBe("token-sintetico");

    vi.stubEnv("BACKUP_S3_ENDPOINT", "https://id:segredo-embutido@s3.exemplo.test");
    expect(requireBackupStorageConfiguration).toThrow(/URL HTTPS sem credenciais/);
    expect(requireBackupStorageConfiguration).toThrow(expect.objectContaining({
      message: expect.not.stringContaining("segredo-embutido"),
    }));
  });

  it("interrompe o ciclo se um dump falhar antes de publicar o manifesto", async () => {
    shell.spawn.mockImplementationOnce(() => exit(0)).mockImplementationOnce(() => exit(1));

    await expect(uploadBackupCycle(cycle, ["daily"])).rejects.toThrow(/evolution.sql.gz.enc/);
    expect(shell.spawn).toHaveBeenCalledTimes(2);
    expect(shell.spawn.mock.calls.every(([, args]) => !args[3].includes("manifest"))).toBe(true);
  });

  it("valida todas as peças e a configuração antes do primeiro upload", async () => {
    vi.stubEnv("BACKUP_S3_SECRET_ACCESS_KEY", "");
    await expect(uploadBackupCycle(cycle, ["daily"])).rejects.toThrow("BACKUP_S3_SECRET_ACCESS_KEY");
    vi.stubEnv("BACKUP_S3_SECRET_ACCESS_KEY", "chave-sintetica");
    await writeFile(cycle.files.evolution, Buffer.alloc(28));
    await expect(uploadBackupCycle(cycle, ["daily"])).rejects.toThrow(/cifrado ausente ou incompleto/);
    expect(shell.spawn).not.toHaveBeenCalled();
  });

  it("recusa dump modificado com o mesmo tamanho e manifesto que pertence a outro ciclo", async () => {
    await expect(uploadBackupCycle({ ...cycle, id: "outro-ciclo" }, ["daily"])).rejects.toThrow(/manifesto cifrado/);
    const altered = await encrypt("Fechai sintética");
    await writeFile(cycle.files.app, altered);
    await expect(uploadBackupCycle(cycle, ["daily"])).rejects.toThrow(/não corresponde ao manifesto/);
    expect(shell.spawn).not.toHaveBeenCalled();
  });

  it("mantém a política de retenção no mesmo prefixo dos objetos publicados", () => {
    const expiration = lifecycle.Rules.flatMap((rule) => rule.Expiration?.Days
      ? [[rule.Filter.Prefix, rule.Expiration.Days]] : []);
    expect(Object.fromEntries(expiration)).toEqual({
      "fechai/daily/": 7, "fechai/weekly/": 28, "fechai/monthly/": 186, "fechai/manual/": 30,
    });
  });
});
