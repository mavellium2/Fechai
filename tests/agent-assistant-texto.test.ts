import { describe, expect, it } from "vitest";
import { parseAssistantText } from "../src/app/(dashboard)/agentes/AssistantText";

describe("texto do assistente", () => {
  it("separa título em negrito, lista e parágrafo", () => {
    const blocks = parseAssistantText("Resumo:\n\n**Como ele conversa**\n- Nome: Rhyan\n- Tom amigável\n\n**Agenda**\n1. Segunda\n2. Terça\nFim.");
    expect(blocks.map((b) => b.kind)).toEqual(["p", "h", "ul", "h", "ol", "p"]);
    expect(blocks[2].lines).toEqual(["Nome: Rhyan", "Tom amigável"]);
    expect(blocks[1].lines).toEqual(["Como ele conversa"]);
  });

  it("linha com negrito no meio da frase continua parágrafo", () => {
    expect(parseAssistantText("Isso é **importante** hoje.").map((b) => b.kind)).toEqual(["p"]);
  });
});
