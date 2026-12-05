import { describe, expect, it } from "vitest";
import { ATTRIBUTES, distribution, factsOf } from "@/modules/client-profile/compare";
import { insightSchema, insightFields } from "@/modules/client-profile/insights";

const client = (professionalCount: number | null, context: Record<string, string>) =>
  factsOf({ state: "SP", city: "Bauru", profile: { niche: "odontologia", specialties: ["implante"], professionalCount, context }, suppliers: [
    { service: "marketing", endedOn: "2026-01", company: { name: "Antiga" } },
    { service: "marketing", endedOn: null, company: { name: "V4" } },
    { service: "atendimento", endedOn: "2026-01", company: { name: "Kommo" } },
  ] });
const attribute = (key: string) => ATTRIBUTES.find((item) => item.key === key)!;

describe("comparar clientes", () => {
  it("transforma o perfil em respostas comparáveis", () => {
    const facts = client(5, { buyReasons: "demora,faltas", ticket: "50000" });
    expect(facts).toMatchObject({ buyReasons: ["demora", "faltas"], professionalCount: ["4_6"], ticket: ["ate_1000"], specialties: ["Implante"], city: ["Bauru/SP"] });
    expect(facts).toMatchObject({ marketing: ["V4"], atendimento: ["Kommo"], trafego: [], unitCount: [] });
  });

  it("calcula o percentual sobre quem informou e compara com todos", () => {
    const all = [client(1, { buyReasons: "demora" }), client(null, { buyReasons: "faltas" }), client(null, {})];
    const result = distribution(attribute("buyReasons"), all.slice(0, 1), all);
    expect(result.informed).toBe(1);
    expect(result.shares).toEqual([{ value: "demora", label: "Demora para responder", count: 1, percent: 100, basePercent: 50 }]);
    expect(distribution(attribute("professionalCount"), all, null)).toMatchObject({ informed: 1, shares: [{ label: "1", percent: 100, basePercent: null }] });
  });

  it("não deixa “nada” conviver com um receio", () => {
    const empty = Object.fromEntries(insightFields("purchase").map((field) => [field.key, ""]));
    expect(insightSchema("purchase").parse({ ...empty, buyBlockers: "preco,nenhum" }).buyBlockers).toBe("preco");
  });
});
