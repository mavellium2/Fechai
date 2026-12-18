import { describe, expect, it } from "vitest";
import {
  hasReadableText,
  knowledgePdfMessage,
  knowledgeSendFailedMessage,
} from "@/modules/knowledge-base/file-messages";

/**
 * 18/12/2026: um PDF falhou no passo a passo do onboarding e a tela disse só
 * "Não foi possível enviar. Tente novamente.". Cada falha precisa dizer o
 * motivo e o que fazer, sem código técnico.
 */
function pdfError(name: string) {
  const cause = new Error("x");
  cause.name = name;
  return new Error("Não consegui ler este PDF.", { cause });
}

describe("mensagens do Cérebro para arquivos", () => {
  it("PDF com senha diz que é a senha", () => {
    expect(knowledgePdfMessage("tabela.pdf", pdfError("PasswordException"))).toMatch(/protegido por senha/);
  });

  it("PDF corrompido diz que o arquivo está incompleto", () => {
    expect(knowledgePdfMessage("tabela.pdf", pdfError("InvalidPDFException"))).toMatch(/corrompido ou incompleto/);
    expect(knowledgePdfMessage("tabela.pdf", pdfError("FormatError"))).toMatch(/corrompido ou incompleto/);
  });

  it("nenhuma mensagem mostra nome de exceção", () => {
    for (const name of ["PasswordException", "InvalidPDFException", "UnknownErrorException"]) {
      const text = knowledgePdfMessage("tabela.pdf", pdfError(name));
      expect(text).not.toMatch(/Exception|Error/);
      expect(text).toContain("tabela.pdf");
    }
  });

  it("PDF escaneado: só marcadores de página não contam como texto", () => {
    expect(hasReadableText("-- 1 of 3 --\n\n-- 2 of 3 --\n-- 3 of 3 --")).toBe(false);
    expect(hasReadableText("Clareamento a partir de R$ 800, em até 10x.")).toBe(true);
  });

  it("envio sem resposta diz qual arquivo e o que fazer", () => {
    expect(knowledgeSendFailedMessage("Tabela de preços")).toMatch(/"Tabela de preços"[^]*conexão[^]*tente novamente/i);
  });
});
