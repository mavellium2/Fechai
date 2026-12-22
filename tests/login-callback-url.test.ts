import { describe, expect, it } from "vitest";
import { safeCallbackUrl } from "@/modules/auth/callback-url";

describe("destino depois do login", () => {
  it("aceita caminho interno, com filtros", () => {
    expect(safeCallbackUrl("/contatos")).toBe("/contatos");
    expect(safeCallbackUrl("/relatorios?periodo=30d#topo")).toBe("/relatorios?periodo=30d#topo");
  });

  it.each([
    undefined,
    ["/contatos", "/agenda"],
    "",
    "contatos",
    "https://exemplo.com",
    "//exemplo.com",
    "/\\exemplo.com",
    "/\t/exemplo.com",
    "/.//exemplo.com",
    "javascript:alert(1)",
    "/login",
    "/login?callbackUrl=%2Fcontatos",
  ])("recusa %j", (value) => {
    expect(safeCallbackUrl(value)).toBeNull();
  });
});
