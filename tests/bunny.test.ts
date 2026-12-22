import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteFromBunny, purgeBunnyUrl, uploadToBunny } from "@/lib/bunny";

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue(new Response(null, { status: 201 }));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("BUNNY_HOST", "storage.exemplo.test");
  vi.stubEnv("BUNNY_STORAGE_ZONE", "zona");
  vi.stubEnv("BUNNY_ACCESS_KEY", "chave-de-teste");
  vi.stubEnv("BUNNY_PULL_ZONE", "cdn.exemplo.test");
  vi.stubEnv("BUNNY_API_KEY", "");
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("caminhos na CDN", () => {
  it("mantém o caminho comum como está", async () => {
    expect(await uploadToBunny("avatars/t1/u1-abc.webp", Buffer.from("x"), "image/webp")).toEqual({ ok: true, url: "https://cdn.exemplo.test/avatars/t1/u1-abc.webp" });
    expect(fetchMock.mock.calls[0]![0]).toBe("https://storage.exemplo.test/zona/avatars/t1/u1-abc.webp");
  });

  it.each(["avatars/../outra-zona/x", "avatars//x", "/x", "a/./b"])("recusa %s sem chamar a CDN", async (path) => {
    expect((await uploadToBunny(path, Buffer.from("x"), "text/plain")).ok).toBe(false);
    await deleteFromBunny(path);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("não deixa o caminho virar consulta, e não codifica duas vezes ao apagar", async () => {
    await uploadToBunny("a/t1?x=1#y/b", Buffer.from("x"), "text/plain");
    expect(fetchMock.mock.calls[0]![0]).toBe("https://storage.exemplo.test/zona/a/t1%3Fx%3D1%23y/b");
    await deleteFromBunny("docs/nome%20antigo.pdf");
    expect(fetchMock.mock.calls[1]![0]).toBe("https://storage.exemplo.test/zona/docs/nome%20antigo.pdf");
  });

  it("registra a falha de mídia sem caminho, URL ou conteúdo do provedor", async () => {
    vi.stubEnv("BUNNY_API_KEY", "purga-em-teste");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const path = "voz/Paciente-Ficticio/5511999991234";
    fetchMock.mockRejectedValueOnce(new Error(path))
      .mockResolvedValueOnce(new Response("texto sintético do paciente", { status: 503 }));

    await deleteFromBunny(path);
    await purgeBunnyUrl("https://cdn.exemplo.test/" + path);
    expect(log.mock.calls).toEqual([
      ["[bunny] falha ao remover arquivo"],
      ["[bunny] falha ao purgar cache", { httpStatus: 503 }],
    ]);
  });
});
