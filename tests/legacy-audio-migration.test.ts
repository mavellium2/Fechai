import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { walk, tenant } = vi.hoisted(() => ({ walk: vi.fn(), tenant: vi.fn() }));
vi.mock("@/modules/voice/legacy-audio-inventory", () => ({ walkLegacyAudioReferences: walk }));
vi.mock("@/lib/prisma", () => ({ prisma: { tenant: { findUnique: tenant } } }));

import { migrateLegacyAudio } from "@/modules/voice/legacy-audio-migration";

const tenantId = "conta-teste";
const conversationId = "conversa-teste";
const path = `voz/${tenantId}/${conversationId}/teste.ogg`;
const valid = { tenantId, conversationId, value: `https://publico.example.test/${path}` };
const privateOrigin = `https://privado.example.test/privada/${path}`;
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
  vi.stubEnv("BUNNY_HOST", "origem.example.test");
  vi.stubEnv("BUNNY_STORAGE_ZONE", "legada");
  vi.stubEnv("BUNNY_ACCESS_KEY", "origem-sintetica");
  vi.stubEnv("BUNNY_AUDIO_HOST", "privado.example.test");
  vi.stubEnv("BUNNY_AUDIO_STORAGE_ZONE", "privada");
  vi.stubEnv("BUNNY_AUDIO_ACCESS_KEY", "privada-sintetica");
  tenant.mockResolvedValue({ id: tenantId });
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
});
