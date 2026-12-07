import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  member: { userId: "member", tenantId: "tenant-a", teamRole: "AGENT" },
  product: vi.fn(),
  permission: vi.fn(),
  unitWhere: vi.fn(),
  message: vi.fn(),
  survey: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: { message: { findFirst: mocks.message }, satisfactionSurvey: { findFirst: mocks.survey } } }));
vi.mock("@/lib/require-product", () => ({ requireProductAccess: mocks.product }));
vi.mock("@/lib/session", () => ({ PermissionDeniedError: class extends Error {}, requirePermission: mocks.permission }));
vi.mock("@/modules/units/units", () => ({ conversationUnitWhere: mocks.unitWhere }));

import { GET } from "@/app/api/conversation-audio/[kind]/[id]/route";
import { deleteBunnyTenantAudio } from "@/lib/bunny";
import { PermissionDeniedError } from "@/lib/session";
import { storeVoiceMessage } from "@/modules/voice/storage";

const path = "voz/tenant-a/conversation/123.ogg";
const privateOrigin = "https://br.storage.example.test/private-audio";
const legacyOrigin = "https://storage.example.test/public-assets";
const legacyUrl = `https://cdn.example.test/${path}`;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", mocks.fetch);
  vi.stubEnv("BUNNY_AUDIO_HOST", "br.storage.example.test");
  vi.stubEnv("BUNNY_AUDIO_STORAGE_ZONE", "private-audio");
  vi.stubEnv("BUNNY_AUDIO_ACCESS_KEY", "private-storage-key");
  vi.stubEnv("BUNNY_HOST", "storage.example.test");
  vi.stubEnv("BUNNY_STORAGE_ZONE", "public-assets");
  vi.stubEnv("BUNNY_ACCESS_KEY", "legacy-storage-key");
  vi.stubEnv("BUNNY_PULL_ZONE", "cdn.example.test");
  vi.stubEnv("BUNNY_API_KEY", "purge-key");
  mocks.permission.mockResolvedValue({ tenantId: "tenant-a", member: mocks.member });
  mocks.unitWhere.mockResolvedValue({ OR: [{ whatsappInstance: { unitId: { in: ["unit-a"] } } }] });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function requestAudio(kind = "message", range?: string) {
  const id = "source-id";
  return GET(new Request(`https://app.example.test/api/conversation-audio/${kind}/${id}`, { headers: range ? { Range: range } : {} }), {
    params: Promise.resolve({ kind, id }),
  });
}

describe("armazenamento de áudio de conversas", () => {
  it("grava arquivos distintos somente na origem privada e retorna uma referência interna", async () => {
    const input = { tenantId: "tenant-a", conversationId: "conversation", audio: Buffer.from("sample"), mime: "audio/webm;codecs=opus" };
    mocks.fetch.mockImplementation(async () => new Response(null, { status: 201 }));
    const results = await Promise.all([storeVoiceMessage(input), storeVoiceMessage(input)]);
    expect(results[0]).toMatch(/^private:voz\/tenant-a\/conversation\/[\w-]+\.webm$/);
    expect(results[0]).not.toEqual(results[1]);
    for (const reference of results) {
      expect(mocks.fetch).toHaveBeenCalledWith(`${privateOrigin}/${reference?.slice("private:".length)}`, expect.objectContaining({
        method: "PUT", redirect: "error", headers: { AccessKey: "private-storage-key", "Content-Type": "audio/webm" },
      }));
    }
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
  });

  it("recusa usar a zona pública para novas gravações", async () => {
    vi.stubEnv("BUNNY_AUDIO_STORAGE_ZONE", "public-assets");
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    expect(await storeVoiceMessage({ tenantId: "tenant-a", conversationId: "conversation", audio: Buffer.from("sample"), mime: "audio/ogg" })).toBeNull();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("limpa só a pasta da conta excluída nas duas origens e invalida o cache legado", async () => {
    mocks.fetch.mockImplementation(async () => new Response(null, { status: 200 }));
    await deleteBunnyTenantAudio("tenant-a");
    for (const [origin, key] of [[privateOrigin, "private-storage-key"], [legacyOrigin, "legacy-storage-key"]]) {
      expect(mocks.fetch).toHaveBeenCalledWith(`${origin}/voz/tenant-a/`, expect.objectContaining({
        method: "DELETE", headers: { AccessKey: key }, redirect: "error",
      }));
    }
    expect(mocks.fetch).toHaveBeenCalledWith(`https://api.bunny.net/purge?url=${encodeURIComponent("https://cdn.example.test/voz/tenant-a/")}`,
      expect.objectContaining({ method: "POST", headers: { AccessKey: "purge-key" } }));
    expect(mocks.fetch).toHaveBeenCalledTimes(3);
  });

  it.each(["", "tenant-a/folder", ".."])("recusa id de conta inválido para a limpeza", async (tenantId) => {
    await deleteBunnyTenantAudio(tenantId);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});

describe("rota privada de mídia", () => {
  it("confere produto e permissão antes de procurar o áudio", async () => {
    mocks.permission.mockRejectedValueOnce(new PermissionDeniedError("conversas:ver"));
    expect((await requestAudio()).status).toBe(403);
    expect(mocks.product).toHaveBeenCalledOnce();
    expect(mocks.permission).toHaveBeenCalledWith("conversas:ver");
    expect(mocks.message).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("inclui conta ativa e unidade na consulta e só lê mídia encontrada no recorte", async () => {
    mocks.message.mockResolvedValueOnce(null);
    expect((await requestAudio()).status).toBe(404);
    expect(mocks.unitWhere).toHaveBeenCalledWith("tenant-a", mocks.member);
    expect(mocks.message).toHaveBeenCalledWith({ where: {
      id: "source-id", conversation: { tenantId: "tenant-a", tenant: { status: "active" }, OR: [{ whatsappInstance: { unitId: { in: ["unit-a"] } } }] },
    }, select: { conversationId: true, audioUrl: true } });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("relê um áudio privado com Range e entrega só cabeçalhos seguros", async () => {
    mocks.message.mockResolvedValueOnce({ conversationId: "conversation", audioUrl: `private:${path}` });
    mocks.fetch.mockResolvedValueOnce(new Response("ab", { status: 206, headers: {
      "content-range": "bytes 0-1/8", "content-length": "2", "content-type": "text/html", "x-origin": "private",
    } }));
    const response = await requestAudio("message", "bytes=0-1");
    expect(mocks.fetch).toHaveBeenCalledWith(`${privateOrigin}/${path}`, expect.objectContaining({
      headers: { AccessKey: "private-storage-key", "Accept-Encoding": "identity", Range: "bytes=0-1" }, redirect: "error",
    }));
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 0-1/8");
    expect(response.headers.get("content-type")).toBe("audio/ogg");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.has("x-origin")).toBe(false);
    expect(await response.text()).toBe("ab");
  });

  it("recorta por streaming quando a origem fornece o arquivo inteiro", async () => {
    mocks.message.mockResolvedValueOnce({ conversationId: "conversation", audioUrl: `private:${path}` });
    const upstream = new ReadableStream<Uint8Array>({
      start(source) {
        source.enqueue(Buffer.from("012"));
        source.enqueue(Buffer.from("345"));
        source.enqueue(Buffer.from("6789"));
        source.close();
      },
    });
    mocks.fetch.mockResolvedValueOnce(new Response(upstream, { headers: { "content-length": "10" } }));

    const response = await requestAudio("message", "bytes=4-6");
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 4-6/10");
    expect(response.headers.get("content-length")).toBe("3");
    expect(await response.text()).toBe("456");
  });

  it("reproduz pesquisa legada pela origem autenticada e prefere a cópia privada", async () => {
    const survey = { conversationId: "conversation", commentAudioUrl: legacyUrl };
    mocks.survey.mockResolvedValue(survey);
    mocks.fetch.mockResolvedValueOnce(new Response(null, { status: 404 })).mockResolvedValueOnce(new Response("legacy"));
    expect(await (await requestAudio("survey")).text()).toBe("legacy");
    expect(mocks.survey).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: "tenant-a", id: "source-id" }) }));
    expect(mocks.fetch).toHaveBeenNthCalledWith(1, `${privateOrigin}/${path}`, expect.any(Object));
    expect(mocks.fetch).toHaveBeenNthCalledWith(2, `${legacyOrigin}/${path}`, expect.objectContaining({ headers: expect.objectContaining({ AccessKey: "legacy-storage-key" }) }));

    mocks.fetch.mockResolvedValueOnce(new Response("private copy"));
    expect(await (await requestAudio("survey")).text()).toBe("private copy");
    expect(mocks.fetch).toHaveBeenCalledTimes(3);
  });

  it.each(["https://other.example.test/voz/tenant-a/conversation/123.ogg", "private:voz/tenant-b/conversation/123.ogg", "private:voz/tenant-a/another-conversation/123.ogg"])("recusa uma referência de outra origem, conta ou conversa", async (audioUrl) => {
    mocks.message.mockResolvedValueOnce({ conversationId: "conversation", audioUrl });
    expect((await requestAudio()).status).toBe(404);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});
