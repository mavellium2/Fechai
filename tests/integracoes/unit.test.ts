import { describe, expect, it } from "vitest";
import { instancesOfUnit, resolveUnit, showUnitSwitcher, whatsappUnitHref } from "@/app/(dashboard)/integracoes/_lib/unit";

const units = [{ id: "a" }, { id: "b" }];

describe("unidade do WhatsApp", () => {
  it("resolve a unidade pedida ou cai na principal", () => {
    expect(resolveUnit(units, "b")?.id).toBe("b");
    expect(resolveUnit(units, "zzz")?.id).toBe("a");
    expect(resolveUnit(units, undefined)?.id).toBe("a");
    expect(resolveUnit([], "a")).toBeUndefined();
  });

  it("atribui linhas sem unidade à principal", () => {
    const rows = [{ unitId: null }, { unitId: "a" }, { unitId: "b" }];
    expect(instancesOfUnit(rows, units, "a")).toHaveLength(2);
    expect(instancesOfUnit(rows, units, "b")).toHaveLength(1);
  });

  it("monta o link: principal limpa, demais com ?unidade=", () => {
    expect(whatsappUnitHref(units, "a")).toBe("/integracoes/whatsapp");
    expect(whatsappUnitHref(units, "b")).toBe("/integracoes/whatsapp?unidade=b");
  });

  it("mostra o seletor só com mais de uma unidade", () => {
    expect(showUnitSwitcher([{ id: "a" }])).toBe(false);
    expect(showUnitSwitcher(units)).toBe(true);
  });
});
