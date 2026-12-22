import { describe, expect, it } from "vitest";
import { filterOptions } from "@/components/ui/select-menu-nav";

const cities = ["Americana", "Campinas", "São Paulo", "São José"].map((label) => ({ label }));
const labels = (query: string) => filterOptions(cities, query).map((city) => city.label);

describe("busca no menu de seleção", () => {
  it("ignora acento e caixa", () => {
    expect(labels("sao")).toEqual(["São Paulo", "São José"]);
    expect(labels("JOSE")).toEqual(["São José"]);
  });

  it("quem começa com o texto vem primeiro", () => {
    expect(labels("ca")).toEqual(["Campinas", "Americana"]);
  });

  it("acha pela dica, como o nome do estado", () => {
    expect(filterOptions([{ label: "SP", hint: "São Paulo" }, { label: "SC", hint: "Santa Catarina" }], "sao p")).toHaveLength(1);
  });

  it("sem texto, devolve tudo", () => {
    expect(labels(" ")).toHaveLength(4);
  });
});
