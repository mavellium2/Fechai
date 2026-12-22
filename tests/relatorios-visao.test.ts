import { describe, expect, it } from "vitest";
import { parsePeriod, reportLinks, resolveView } from "@/app/(dashboard)/relatorios/report-params";

const access = { affiliateOnly: false, isAffiliate: false, hasMonth: false, restrictedUnits: false };

describe("Relatórios · visão aberta", () => {
  it("sem visão ou com visão inválida, abre a operacional", () => {
    expect(resolveView(undefined, access)).toBe("operacional");
    expect(resolveView("xx", access)).toBe("operacional");
  });

  it("quem atua só em algumas unidades não abre as visões da conta (SEG-07)", () => {
    for (const visao of ["financeiro", "leads", "campanhas", "satisfacao", "mensal"]) {
      expect(resolveView(visao, { ...access, hasMonth: true, restrictedUnits: true })).toBe("operacional");
    }
    expect(resolveView("afiliados", { ...access, isAffiliate: true, restrictedUnits: true })).toBe("afiliados");
  });

  it("afiliados exige cadastro e o mensal exige mês publicado", () => {
    expect(resolveView("afiliados", access)).toBe("operacional");
    expect(resolveView("mensal", access)).toBe("operacional");
    expect(resolveView("mensal", { ...access, hasMonth: true })).toBe("mensal");
  });

  it("quem só afilia fica na aba de afiliados", () => {
    expect(resolveView("financeiro", { ...access, affiliateOnly: true })).toBe("afiliados");
  });
});

describe("Relatórios · endereços", () => {
  it("período inválido vira 30 dias", () => {
    expect(parsePeriod("zz")).toBe("30");
    expect(parsePeriod("ano")).toBe("ano");
  });

  it("trocar de visão mantém período, mês e unidade; intervalo escolhido vence o período", () => {
    const links = reportLinks({ period: "7", month: "2026-01", unitParam: "u1" });
    expect(links.viewHref("leads")).toBe("/relatorios?periodo=7&visao=leads&mes=2026-01&unidade=u1");
    expect(links.unitHref("todas")).toBe("/relatorios?periodo=7&visao=operacional&mes=2026-01");
    const custom = reportLinks({ period: "30", de: "2026-01-01", ate: "2026-01-09", month: null, unitParam: null });
    expect(custom.exportHref()).toBe("/relatorios/export?de=2026-01-01&ate=2026-01-09");
  });
});
