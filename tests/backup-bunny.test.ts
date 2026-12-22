import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bunnyBackupConfiguration, expireBunnyBackups, expiredCycles, uploadBunnyBackup } from "../scripts/backup-bunny";
import { requireBackupStorageConfiguration } from "../scripts/backup-offsite";

const fetchMock = vi.fn();
const base = "https://br.storage.bunnycdn.com/backup-sintetico/fechai";
const now = Date.parse("2026-12-22T02:00:00Z");
const cycle = (day: string, tier = "daily") => `fechai-${tier}-${day}T02-00-00-000Z-00000000-0000-4000-8000-000000000000`;

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("BACKUP_BUNNY_HOST", "br.storage.bunnycdn.com");
  vi.stubEnv("BACKUP_BUNNY_STORAGE_ZONE", "backup-sintetico");
  vi.stubEnv("BACKUP_BUNNY_ACCESS_KEY", "chave-sintetica");
  vi.stubEnv("BACKUP_S3_BUCKET", "");
  vi.stubEnv("BUNNY_STORAGE_ZONE", "midia");
  vi.stubEnv("BUNNY_AUDIO_STORAGE_ZONE", "audio");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("backup na Storage Zone da Bunny", () => {
  it("exige zona própria, host da Bunny e um único destino", () => {
    expect(requireBackupStorageConfiguration).not.toThrow();
    for (const [name, value, message] of [
      ["BACKUP_BUNNY_STORAGE_ZONE", "audio", /zone própria/i],
      ["BACKUP_BUNNY_HOST", "exemplo.test/br.storage.bunnycdn.com", /BACKUP_BUNNY_HOST/],
      ["BACKUP_BUNNY_ACCESS_KEY", "", /BACKUP_BUNNY_ACCESS_KEY/],
      ["BACKUP_S3_BUCKET", "outro-destino", /único destino/],
    ] as const) {
      const previous = process.env[name];
      vi.stubEnv(name, value);
      expect(requireBackupStorageConfiguration).toThrow(message);
      vi.stubEnv(name, previous);
    }
  });

  it("envia o arquivo com o SHA-256 para a Bunny conferir e só aceita 201", async () => {
    const directory = await mkdtemp(join(tmpdir(), "fechai-bunny-test-"));
    try {
      const file = join(directory, "app.sql.gz.enc");
      await writeFile(file, "conteudo cifrado");
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 201 }));
      await uploadBunnyBackup(bunnyBackupConfiguration(), "daily", cycle("2026-12-22"), file, "app.sql.gz.enc");
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(`${base}/daily/${cycle("2026-12-22")}/app.sql.gz.enc`);
      expect(init).toMatchObject({ method: "PUT", redirect: "error", headers: {
        AccessKey: "chave-sintetica", Checksum: createHash("sha256").update("conteudo cifrado").digest("hex").toUpperCase(),
      } });
      expect(await (init.body as Blob).text()).toBe("conteudo cifrado");

      fetchMock.mockResolvedValueOnce(new Response(null, { status: 200 }));
      await expect(uploadBunnyBackup(bunnyBackupConfiguration(), "daily", "ciclo", file, "app.sql.gz.enc")).rejects.toThrow(/recusou/);
      fetchMock.mockRejectedValueOnce(new Error("chave-sintetica"));
      await expect(uploadBunnyBackup(bunnyBackupConfiguration(), "daily", "ciclo", file, "app.sql.gz.enc")).rejects.toThrow(/^(?!.*chave-sintetica)/);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("expira por data, ignora nomes desconhecidos e guarda sempre as três mais novas", () => {
    const recent = ["2026-12-22", "2026-12-21", "2026-12-20", "2026-12-15"].map((day) => cycle(day));
    const old = cycle("2026-12-10");
    expect(expiredCycles([old, "anotacoes", ...recent], 7, now)).toEqual([old]);
    const stale = ["2026-05-03", "2026-05-02", "2026-05-01"].map((day) => cycle(day));
    expect(expiredCycles(stale, 7, now)).toEqual([]);
  });

  it("apaga na Bunny somente as pastas vencidas da categoria do ciclo", async () => {
    const names = ["2026-12-22", "2026-12-21", "2026-12-20", "2026-12-01"].map((day) => cycle(day));
    fetchMock
      .mockResolvedValueOnce(Response.json([...names.map((ObjectName) => ({ ObjectName, IsDirectory: true })), { ObjectName: cycle("2026-01-01"), IsDirectory: false }]))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    await expireBunnyBackups(["daily"], now);
    expect(fetchMock.mock.calls.map(([url, init]) => [init.method ?? "GET", url])).toEqual([
      ["GET", `${base}/daily/`], ["DELETE", `${base}/daily/${cycle("2026-12-01")}/`],
    ]);
  });

  it("não apaga nada quando a listagem falha", async () => {
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 401 }));
    await expect(expireBunnyBackups(["daily"], now)).rejects.toThrow(/listar/);
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
