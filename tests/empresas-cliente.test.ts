import { describe, expect, it } from "vitest";
import { completeness } from "@/modules/client-profile/completeness";
import { byService, linkSchema, periodLabel, supplierKey, type ClientSupplierRow } from "@/modules/client-profile/suppliers";

const link = { id: null, service: "marketing" as const, none: false, companyName: "V4", contact: null, startedOn: "2026-10", ended: false, endedOn: "", endReason: "", note: "", replacedReason: "Resultado" };
const row = (id: string, endedOn: string | null): ClientSupplierRow => ({ id, service: "marketing", startedOn: null, endedOn, endReason: null, note: null, company: null });

describe("empresas e softwares do cliente", () => {
  it("reconhece a mesma empresa escrita de outro jeito", () => {
    expect(supplierKey("  Tégbe  Digital ")).toBe(supplierKey("tegbe digital"));
  });

  it("separa o atual dos anteriores, do mais recente ao mais antigo", () => {
    const marketing = byService([row("a", "2025-01"), row("b", null), row("c", "2026-03")])[0]!;
    expect(marketing.current?.id).toBe("b");
    expect(marketing.past.map((item) => item.id)).toEqual(["c", "a"]);
    expect(periodLabel({ startedOn: "2025-02", endedOn: "2026-03" })).toBe("de 02/2025 a 03/2026");
  });

  it("valida nome, saída e contato", () => {
    expect(linkSchema.safeParse(link).success).toBe(true);
    expect(linkSchema.safeParse({ ...link, companyName: " " }).success).toBe(false);
    expect(linkSchema.safeParse({ ...link, none: true, companyName: "" }).success).toBe(true);
    expect(linkSchema.safeParse({ ...link, ended: true }).success).toBe(false);
    expect(linkSchema.safeParse({ ...link, ended: true, endedOn: "2026-09" }).success).toBe(false);
    expect(linkSchema.safeParse({ ...link, contact: { name: "Ana", role: "", phone: "123", email: "" } }).success).toBe(false);
  });

  it("conta no preenchimento, inclusive o texto anotado antes", () => {
    const base = { address: {}, hasPeople: false, hasMainContact: false, hasLogo: false };
    const missing = completeness({ ...base, profile: { context: { marketingCompany: "Tegbe" } }, services: ["trafego"] })
      .sections.find((item) => item.param === "parceiros")!.missing;
    expect(missing).not.toContain("Marketing");
    expect(missing).not.toContain("Tráfego pago");
    expect(missing).toContain("Sistema de gestão");
  });
});
