import { afterEach, describe, expect, it, vi } from "vitest";
import { GeminiProvider } from "@/modules/ai/providers/gemini";
import type { LlmMessage } from "@/modules/ai/types";

/**
 * O Gemini manda `thoughtSignature` junto da chamada de função e recusa com 400
 * a volta que não a devolve: o agente executava a ferramenta e não respondia.
 */
const reply = (parts: unknown[]) => new Response(JSON.stringify({ candidates: [{ content: { parts } }] }));

afterEach(() => vi.unstubAllGlobals());

describe("assinatura das chamadas de função do Gemini", () => {
  it("guarda a assinatura e a devolve, com as respostas paralelas juntas", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(reply([{ functionCall: { name: "a", args: {} }, thoughtSignature: "abc" }, { functionCall: { name: "b" } }]))
      .mockResolvedValueOnce(reply([{ text: "pronto" }]));
    vi.stubGlobal("fetch", fetch);
    const gemini = new GeminiProvider("gemini-2.5-flash", "chave");

    const first = await gemini.complete([{ role: "user", content: "oi" }], []);
    expect(first.toolCalls.map((c) => c.signature)).toEqual(["abc", undefined]);

    const messages: LlmMessage[] = [
      { role: "user", content: "oi" },
      { role: "assistant", content: "", toolCalls: first.toolCalls },
      ...first.toolCalls.map((c) => ({ role: "tool" as const, toolCallId: c.id, content: "ok" })),
    ];
    await gemini.complete(messages, []);

    const { contents } = JSON.parse(fetch.mock.calls[1]![1].body);
    expect(contents).toHaveLength(3);
    expect(contents[1].parts[0].thoughtSignature).toBe("abc");
    expect(contents[1].parts[1]).not.toHaveProperty("thoughtSignature");
    expect(contents[2].parts.map((p: { functionResponse: { name: string } }) => p.functionResponse.name)).toEqual(["a", "b"]);
  });

  it("chamada vinda de outro provedor leva o valor aceito pela API", async () => {
    const fetch = vi.fn().mockResolvedValue(reply([{ text: "ok" }]));
    vi.stubGlobal("fetch", fetch);
    await new GeminiProvider("gemini-2.5-flash", "chave").complete(
      [{ role: "assistant", content: "", toolCalls: [{ id: "a::0", name: "a", arguments: {} }] }],
      [],
    );
    expect(JSON.parse(fetch.mock.calls[0]![1].body).contents[0].parts[0].thoughtSignature).toBe("skip_thought_signature_validator");
  });
});
