import { describe, expect, it } from "vitest";
import { displayName } from "@/lib/format";
import { ageOn } from "@/lib/calendar-date";

describe("displayName", () => {
  it("capitaliza nome todo em minúsculas, mantendo as partículas", () => {
    expect(displayName("adailton araujo dos santos e silva")).toBe("Adailton Araujo dos Santos e Silva");
    expect(displayName("érica d'ávila")).toBe("Érica D'ávila");
  });

  it("não mexe em quem já tem maiúscula", () => {
    expect(displayName("iPhone da Ana")).toBe("iPhone da Ana");
  });
});

describe("ageOn", () => {
  it("conta só os anos completos", () => {
    expect(ageOn("1984-12-12", "2026-12-11")).toBe(41);
    expect(ageOn("1984-12-11", "2026-12-11")).toBe(42);
  });
});
