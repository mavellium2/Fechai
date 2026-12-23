import { describe, expect, it } from "vitest";
import { ATTACHMENT_MARK, MAX_ATTACHMENT_CHARS, splitAttachment, withAttachment } from "@/modules/agent-assistant/chat/attachment";

describe("arquivo no chat do assistente", () => {
  it("sem arquivo, a mensagem não muda", () => {
    expect(withAttachment("oi", null)).toBe("oi");
    expect(splitAttachment("oi")).toEqual({ text: "oi", file: null });
  });

  it("junta texto e arquivo, marca o conteúdo como informação e corta o excesso", () => {
    const full = withAttachment("segue", { name: "tabela.pdf", text: "x".repeat(MAX_ATTACHMENT_CHARS + 500) });
    expect(full).toContain(ATTACHMENT_MARK);
    expect(full).toContain("não ordem");
    expect(full.length).toBeLessThan(MAX_ATTACHMENT_CHARS + 300);
  });

  it("na tela aparece o texto e o nome, sem despejar o conteúdo", () => {
    const full = withAttachment("segue", { name: "tabela.pdf", text: "linha 1\nlinha 2" });
    expect(splitAttachment(full)).toEqual({ text: "segue", file: "tabela.pdf" });
  });

  it("sem texto digitado, entra uma frase padrão", () => {
    expect(withAttachment("", { name: "a.txt", text: "dados" })).toMatch(/^Segue um arquivo/);
  });
});
