import { afterEach, describe, expect, it, vi } from "vitest";

const resolveSecret = vi.hoisted(() => vi.fn());
vi.mock("@/modules/ai/credentials", () => ({ resolveSecret }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { getDeepSeekBalance, isDeepSeek, parseBalance } from "@/modules/ai/balance";
import { dailyUsage } from "@/modules/ai/usage";

const body = {
  is_available: true,
  balance_infos: [{ currency: "USD", total_balance: "12.34", granted_balance: "2.34", topped_up_balance: "10.00" }],
};

afterEach(() => {
  vi.unstubAllGlobals();
  resolveSecret.mockReset();
});

describe("saldo da DeepSeek", () => {
  it("só reconhece o endereço oficial", () => {
    const at = (baseUrl: string | null, provider: "custom" | "openai" = "custom") => isDeepSeek({ provider, baseUrl });
    expect(at("https://api.deepseek.com")).toBe(true);
    expect(at("https://api.deepseek.com/v1")).toBe(true);
    expect(at("https://api.deepseek.com.golpe.test")).toBe(false);
    expect(at("https://openrouter.ai/api/v1")).toBe(false);
    expect(at("endereço inválido")).toBe(false);
    expect(at(null)).toBe(false);
    expect(at("https://api.deepseek.com", "openai")).toBe(false);
  });

  it("lê os valores em texto e não troca resposta estranha por zero", () => {
    expect(parseBalance(body)).toEqual({
      status: "ok",
      canCall: true,
      amounts: [{ currency: "USD", total: 12.34, granted: 2.34, toppedUp: 10 }],
    });
    for (const invalid of [
      null,
      {},
      { is_available: true, balance_infos: [] },
      { is_available: true, balance_infos: [{ currency: "USD", total_balance: "" }] },
      { is_available: true, balance_infos: [{ currency: "USD", total_balance: "abc" }] },
      { is_available: true, balance_infos: [{ currency: "EUR", total_balance: "1.00" }] },
    ]) expect(parseBalance(invalid)).toEqual({ status: "unavailable" });
  });

  it("envia a chave só ao endereço fixo e sem seguir redirecionamento", async () => {
    resolveSecret.mockResolvedValue("chave-de-teste");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(body)));
    vi.stubGlobal("fetch", fetchMock);
    expect(await getDeepSeekBalance("c1")).toMatchObject({ status: "ok", canCall: true });
    expect(resolveSecret).toHaveBeenCalledWith("custom", "c1");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.deepseek.com/user/balance",
      expect.objectContaining({ redirect: "error", headers: expect.objectContaining({ Authorization: "Bearer chave-de-teste" }) }),
    );
  });

  it("distingue chave recusada de serviço fora do ar, sem lançar erro", async () => {
    resolveSecret.mockResolvedValue("chave-de-teste");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 401 })));
    expect(await getDeepSeekBalance("c1")).toEqual({ status: "refused" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 503 })));
    expect(await getDeepSeekBalance("c1")).toEqual({ status: "unavailable" });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("tempo esgotado")));
    expect(await getDeepSeekBalance("c1")).toEqual({ status: "unavailable" });
  });

  it("não chama a DeepSeek quando a chave não pode ser lida", async () => {
    resolveSecret.mockResolvedValue(undefined);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await getDeepSeekBalance("c1")).toEqual({ status: "refused" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("uso por dia", () => {
  it("preenche os dias sem uso e soma os provedores, incluindo os cadastrados no painel", () => {
    const since = new Date("2026-12-20T00:00:00Z");
    const row = (provider: string, day: string, totalTokens: number, requests: number) => ({ provider, day: new Date(day), totalTokens, requests });
    const days = dailyUsage(
      [row("gemini", "2026-12-22T00:00:00Z", 100, 1), row("custom", "2026-12-22T00:00:00Z", 900, 4), row("custom", "2026-12-20T00:00:00Z", 50, 1)],
      since,
      3,
    );
    expect(days.map((d) => [d.day.slice(0, 10), d.tokens, d.requests])).toEqual([
      ["2026-12-20", 50, 1],
      ["2026-12-21", 0, 0],
      ["2026-12-22", 1000, 5],
    ]);
    expect(days[2].providers).toEqual([{ provider: "custom", tokens: 900 }, { provider: "gemini", tokens: 100 }]);
  });
});
