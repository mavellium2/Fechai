import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { walk, tenant, replace, lock } = vi.hoisted(() => ({ walk: vi.fn(), tenant: vi.fn(), replace: vi.fn(), lock: vi.fn() }));
vi.mock("@/modules/voice/legacy-audio-inventory", () => ({
  walkLegacyAudioReferences: walk, replaceAudioReferences: replace, withActiveAudioReference: lock,
}));
vi.mock("@/lib/prisma", () => ({ prisma: { tenant: { findUnique: tenant } } }));

import { migrateLegacyAudio } from "@/modules/voice/legacy-audio-migration";
import { migratedVoicePath } from "@/lib/voice-path";

const tenantId = "conta-teste";
const conversationId = "conversa-teste";
const path = `voz/${tenantId}/${conversationId}/teste.ogg`;
const valid = { tenantId, conversationId, value: `https://publico.example.test/${path}` };
const privateOrigin = `https://privado.example.test/privada/${migratedVoicePath(path)}`;
const original = `https://origem.example.test/legada/${path}`;
const playerBytes = Buffer.from("audio fictício");
const fetcher = vi.fn<typeof fetch>();

function inventory(...items: (typeof valid | null)[]) {
  walk.mockImplementationOnce(async (account, visit) => {
    expect(account).toBe(tenantId);
    for (const item of items) await visit(item);
  });
}

function audio(content = playerBytes) {
  return new Response(new Uint8Array(content), { headers: { "content-length": String(content.length) } });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", fetcher);
  vi.stubEnv("BUNNY_PULL_ZONE", "publico.example.test");
  vi.stubEnv("BUNNY_API_KEY", "purge-sintetico");
  vi.stubEnv("BUNNY_AUDIO_LEGACY_DOMAINS", "");
  vi.stubEnv("BUNNY_HOST", "origem.example.test");
  vi.stubEnv("BUNNY_STORAGE_ZONE", "legada");
  vi.stubEnv("BUNNY_ACCESS_KEY", "origem-sintetica");
  vi.stubEnv("BUNNY_AUDIO_HOST", "privado.example.test");
  vi.stubEnv("BUNNY_AUDIO_STORAGE_ZONE", "privada");
  vi.stubEnv("BUNNY_AUDIO_ACCESS_KEY", "privada-sintetica");
  tenant.mockResolvedValue({ id: tenantId });
  lock.mockImplementation((_reference, copy) => copy());
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("migração das referências legadas", () => {
  it("deduplica Mensagens e Satisfação e rejeita referências de fora sem abrir áudio", async () => {
    inventory(valid, { ...valid, value: valid.value.replace("teste.ogg", "%74este.ogg") },
      { ...valid, value: valid.value.replace(tenantId, "outra-conta") },
      { ...valid, value: "https://nao-confiavel.example.test/" + path }, null);

    await expect(migrateLegacyAudio(tenantId, "inventario")).resolves.toMatchObject({
      references: 5, objects: 1, duplicates: 1, invalid: 3,
    });
    expect(tenant).toHaveBeenCalledWith({ where: { id: tenantId }, select: { id: true } });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("só copia um destino ausente, compara o arquivo gravado e aceita a reexecução sem outro PUT", async () => {
    inventory(valid, valid);
    inventory(valid);
    fetcher.mockResolvedValueOnce(audio()).mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 201 })).mockResolvedValueOnce(audio())
      .mockResolvedValueOnce(audio()).mockResolvedValueOnce(audio());

    await expect(migrateLegacyAudio(tenantId, "copiar")).resolves.toMatchObject({ copied: 1, duplicates: 1, failures: 0 });
    await expect(migrateLegacyAudio(tenantId, "copiar")).resolves.toMatchObject({ copied: 0, matching: 1, failures: 0 });
    const writes = fetcher.mock.calls.filter(([, options]) => options?.method);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject([privateOrigin, {
      method: "PUT", body: playerBytes, headers: { AccessKey: "privada-sintetica", "Content-Type": "audio/ogg" },
    }]);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([original, privateOrigin, privateOrigin, privateOrigin, original, privateOrigin]);
  });

  it("não recria o arquivo se a referência sumir enquanto os bytes são lidos", async () => {
    inventory(valid);
    fetcher.mockResolvedValueOnce(audio());
    lock.mockRejectedValueOnce(new Error("A referência foi retirada."));
    await expect(migrateLegacyAudio(tenantId, "copiar")).resolves.toMatchObject({ copied: 0, failures: 1 });
    expect(lock).toHaveBeenCalledWith(expect.objectContaining(valid), expect.any(Function));
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([original]);
  });

  it("classifica verificação incompleta e divergência sem sobrescrever o destino", async () => {
    inventory(valid);
    inventory(valid);
    fetcher.mockResolvedValueOnce(audio()).mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(audio()).mockResolvedValueOnce(audio(Buffer.from("Audio fictício")));

    await expect(migrateLegacyAudio(tenantId, "verificar")).resolves.toMatchObject({ copyPending: 1, copied: 0 });
    await expect(migrateLegacyAudio(tenantId, "copiar")).resolves.toMatchObject({ conflicts: 1, copied: 0 });
    expect(fetcher.mock.calls.every(([, options]) => options?.method === undefined)).toBe(true);
  });

  it("sinaliza origem ausente, leitura parcial e cópia cujo conteúdo falha na verificação", async () => {
    inventory(valid);
    inventory(valid);
    inventory(valid);
    fetcher.mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(new Uint8Array(playerBytes), { status: 206 }))
      .mockResolvedValueOnce(audio()).mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 201 })).mockResolvedValueOnce(audio(Buffer.from("áudio truncado")));

    await expect(migrateLegacyAudio(tenantId, "copiar")).resolves.toMatchObject({ sourceMissing: 1, copied: 0 });
    await expect(migrateLegacyAudio(tenantId, "copiar")).resolves.toMatchObject({ failures: 1, copied: 0 });
    await expect(migrateLegacyAudio(tenantId, "copiar")).resolves.toMatchObject({ failures: 1, copied: 0 });
    expect(fetcher.mock.calls.filter(([, options]) => options?.method === "PUT")).toHaveLength(1);
  });

  it("recusa zonas iguais ou conta indisponível antes de enumerar os arquivos", async () => {
    vi.stubEnv("BUNNY_AUDIO_STORAGE_ZONE", "LEGADA");
    await expect(migrateLegacyAudio(tenantId, "copiar")).rejects.toThrow("zonas são distintas");
    tenant.mockResolvedValueOnce(null);
    await expect(migrateLegacyAudio(tenantId, "inventario")).rejects.toThrow("Conta indisponível");
    expect(walk).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("requer confirmação da mesma conta e a chave de purge antes de finalizar", async () => {
    await expect(migrateLegacyAudio(tenantId, "finalizar", "outra-conta")).rejects.toThrow("Confirme");
    vi.stubEnv("BUNNY_API_KEY", "");
    await expect(migrateLegacyAudio(tenantId, "finalizar", tenantId)).rejects.toThrow("purge");
    expect(fetcher).not.toHaveBeenCalled();
    expect(walk).not.toHaveBeenCalled();
  });

  it("encaminha variantes de URL para revisão antes da comprovação de bloqueio ou finalização", async () => {
    const encoded = { ...valid, value: valid.value.replace("teste.ogg", "%74este.ogg") };
    inventory(encoded);
    inventory(valid, encoded);
    await expect(migrateLegacyAudio(tenantId, "verificar-bloqueio")).resolves.toMatchObject({ invalid: 1, publicBlocked: 0 });
    await expect(migrateLegacyAudio(tenantId, "finalizar", tenantId)).resolves.toMatchObject({ invalid: 1, finalized: 0 });
    expect(fetcher).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it("consulta os domínios sem credencial e recusa redirecionamento ou falha de rede como prova de bloqueio", async () => {
    vi.stubEnv("BUNNY_AUDIO_LEGACY_DOMAINS", "alternativo.example.test");
    inventory(valid);
    inventory(valid);
    inventory(valid);
    fetcher.mockResolvedValueOnce(new Response(null, { status: 403 })).mockResolvedValueOnce(new Response(null, { status: 307 }))
      .mockRejectedValueOnce(new Error("indisponível")).mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 403 }));
    await expect(migrateLegacyAudio(tenantId, "verificar-bloqueio")).resolves.toMatchObject({ publicUnconfirmed: 1 });
    await expect(migrateLegacyAudio(tenantId, "verificar-bloqueio")).resolves.toMatchObject({ failures: 1 });
    await expect(migrateLegacyAudio(tenantId, "verificar-bloqueio")).resolves.toMatchObject({ publicBlocked: 1 });
    expect(fetcher.mock.calls[1][0]).toBe(`https://alternativo.example.test/${path}`);
    for (const [, options] of fetcher.mock.calls) {
      expect(options).toMatchObject({ redirect: "manual", credentials: "omit", cache: "no-store" });
      expect(options?.headers).toBeUndefined();
      expect(options?.method).toBeUndefined();
    }
  });

  it("preserva o original com destino divergente, URL pública ou referência alterada concorrentemente", async () => {
    inventory(valid);
    inventory(valid);
    inventory(valid);
    fetcher.mockResolvedValueOnce(audio()).mockResolvedValueOnce(audio(Buffer.from("outro")))
      .mockResolvedValueOnce(audio()).mockResolvedValueOnce(audio()).mockResolvedValueOnce(audio())
      .mockResolvedValueOnce(audio()).mockResolvedValueOnce(audio()).mockResolvedValueOnce(new Response(null, { status: 403 }));
    replace.mockRejectedValueOnce(new Error("alterado"));
    await expect(migrateLegacyAudio(tenantId, "finalizar", tenantId)).resolves.toMatchObject({ conflicts: 1 });
    await expect(migrateLegacyAudio(tenantId, "finalizar", tenantId)).resolves.toMatchObject({ publicUnconfirmed: 1 });
    await expect(migrateLegacyAudio(tenantId, "finalizar", tenantId)).resolves.toMatchObject({ failures: 1 });
    expect(fetcher.mock.calls.every(([, options]) => !options?.method)).toBe(true);
    expect(replace).toHaveBeenCalledOnce();
  });

  it("retoma após falha no purge, valida a ausência pública e só então conclui as duas referências", async () => {
    inventory(valid, valid);
    const absent = () => new Response(null, { status: 404 });
    const blocked = () => new Response(null, { status: 403 });
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    fetcher.mockResolvedValueOnce(audio()).mockResolvedValueOnce(audio()).mockResolvedValueOnce(blocked())
      .mockResolvedValueOnce(new Response()).mockResolvedValueOnce(absent()).mockResolvedValueOnce(new Response(null, { status: 500 }));
    await expect(migrateLegacyAudio(tenantId, "finalizar", tenantId)).resolves.toMatchObject({ failures: 1, finalized: 0 });
    expect(replace).toHaveBeenCalledOnce();
    const pending = replace.mock.calls[0][2];
    expect(pending).toMatch(/^migrating:[a-f0-9]{64}:voz\//);
    expect(replace.mock.calls[0][1]).toBe(2);
    expect(fetcher.mock.calls[3]).toMatchObject([original, { method: "DELETE", redirect: "error" }]);
    expect(fetcher.mock.calls[5]).toMatchObject([`https://api.bunny.net/purge?url=${encodeURIComponent(valid.value)}`,
      { method: "POST", headers: { AccessKey: "purge-sintetico" }, redirect: "error" }]);
    const resumed = { ...valid, value: pending };
    inventory(resumed, resumed);
    fetcher.mockResolvedValueOnce(audio()).mockResolvedValueOnce(absent()).mockResolvedValueOnce(blocked())
      .mockResolvedValueOnce(absent()).mockResolvedValueOnce(absent()).mockResolvedValueOnce(new Response()).mockResolvedValueOnce(blocked());
    await expect(migrateLegacyAudio(tenantId, "finalizar", tenantId)).resolves.toMatchObject({ failures: 0, finalized: 1 });
    expect(replace).toHaveBeenLastCalledWith(expect.objectContaining(resumed), 2, `private:${migratedVoicePath(path)}`);
    expect(fetcher.mock.calls.filter(([, options]) => options?.method === "DELETE").every(([url]) => url === original)).toBe(true);
    vi.restoreAllMocks();
  });
});
