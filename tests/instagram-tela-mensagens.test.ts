import { describe, expect, it } from "vitest";
import { GENERIC_INSTAGRAM_ERROR, instagramErrorMessage } from "@/app/(dashboard)/integracoes/instagram/messages";

describe("instagramErrorMessage", () => {
  it("sem código não mostra erro", () => {
    expect(instagramErrorMessage(undefined)).toBeNull();
  });
  it("mapeia código conhecido e cai no genérico no desconhecido", () => {
    expect(instagramErrorMessage("conta_nao_profissional")).toMatch(/profissional/);
    expect(instagramErrorMessage("qualquer_coisa")).toBe(GENERIC_INSTAGRAM_ERROR);
    expect(instagramErrorMessage("constructor")).toBe(GENERIC_INSTAGRAM_ERROR);
  });
});
