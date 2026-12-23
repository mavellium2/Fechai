import { describe, expect, it } from "vitest";
import { GENERIC_INSTAGRAM_ERROR, instagramErrorMessage } from "@/app/(dashboard)/integracoes/instagram/messages";

describe("instagramErrorMessage", () => {
  it("sem código não mostra erro", () => {
    expect(instagramErrorMessage(undefined)).toBeNull();
  });
  it("mapeia código conhecido e cai no genérico no desconhecido", () => {
    expect(instagramErrorMessage("autorizacao")).toMatch(/profissional/);
    expect(instagramErrorMessage("qualquer_coisa")).toBe(GENERIC_INSTAGRAM_ERROR);
    expect(instagramErrorMessage("constructor")).toBe(GENERIC_INSTAGRAM_ERROR);
  });

  it("cada código que o retorno da conexão devolve tem texto próprio", () => {
    // Os mesmos códigos de /api/integrations/instagram/callback.
    for (const code of ["indisponivel", "negado", "estado", "permissao", "limite", "autorizacao", "outra_conta", "webhook"]) {
      expect(instagramErrorMessage(code), code).not.toBe(GENERIC_INSTAGRAM_ERROR);
    }
  });
});
