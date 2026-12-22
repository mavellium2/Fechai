import { describe, expect, it } from "vitest";
import { igsidOf, instagramPhone, isInstagramPhone, withinInstagramWindow } from "@/modules/instagram/identity";

describe("identidade do contato do Instagram", () => {
  it("monta e lê o telefone ig:<IGSID> sem confundir com WhatsApp ou widget", () => {
    expect(instagramPhone("17841400000000")).toBe("ig:17841400000000");
    expect(igsidOf("ig:17841400000000")).toBe("17841400000000");
    for (const phone of ["5511987654321", "web:abc", "sandbox:1", "ig:", "ig:abc", "", null, undefined]) {
      expect(isInstagramPhone(phone)).toBe(false);
      expect(igsidOf(phone)).toBeNull();
    }
    expect(() => instagramPhone("abc")).toThrow();
  });

  it("a janela de resposta é de 24 horas depois da última mensagem recebida", () => {
    const now = new Date("2026-12-22T12:00:00Z");
    expect(withinInstagramWindow(new Date("2026-12-21T12:01:00Z"), now)).toBe(true);
    expect(withinInstagramWindow(new Date("2026-12-21T11:59:00Z"), now)).toBe(false);
    expect(withinInstagramWindow(null, now)).toBe(false);
  });
});
