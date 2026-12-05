import { describe, expect, it } from "vitest";
import { addressFromText, addressLine, effectiveAddress } from "@/modules/contacts/address";

describe("endereço dito na conversa", () => {
  it.each([
    ["Marília", { city: "Marília" }],
    ["Ahh eu moro em marilia", { city: "Marília" }],
    ["Marília - SP", { city: "Marília", state: "SP" }],
    ["moro em Marília SP.", { city: "Marília", state: "SP" }],
    ["Rua São Paulo, 120, bairro Centro, Marília/SP, CEP 17500-000", { street: "Rua São Paulo", addressNumber: "120", neighborhood: "Centro", city: "Marília", state: "SP", zipCode: "17500000" }],
    ["Av. Sampaio Vidal 45", { street: "Av. Sampaio Vidal", addressNumber: "45" }],
  ])("lê %s", (text, expected) => {
    expect(addressFromText(text)).toEqual(expected);
  });

  it("sem certeza, não preenche", () => {
    expect(addressFromText("perto do shopping")).toEqual({});
    expect(addressFromText("não quero informar")).toEqual({});
  });

  it("preenche enquanto a equipe não mexeu, sem misturar com o endereço da cidade antiga", () => {
    expect(effectiveAddress({}, { city: "Marília" })).toMatchObject({ city: "Marília", street: null });
    expect(effectiveAddress({ city: "Bauru", street: "Rua A" }, { endereco: "moro em Marília" })).toMatchObject({ city: "Marília", street: null });
    expect(effectiveAddress({ city: "Bauru", addressEditedAt: new Date() }, { endereco: "Marília" })).toMatchObject({ city: "Bauru" });
  });

  it("monta a linha que o agente passa a usar", () => {
    expect(addressLine({ street: "Rua A", addressNumber: "1", complement: null, neighborhood: "Centro", city: "Marília", state: "SP", zipCode: "17500000" }))
      .toBe("Rua A, 1, Centro, Marília - SP, CEP 17500-000");
  });
});
