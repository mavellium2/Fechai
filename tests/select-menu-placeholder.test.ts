import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SelectMenu } from "@/components/ui/select-menu";

const options = [{ value: "a", label: "Primeira" }, { value: "b", label: "Segunda" }];
const render = (value: string, placeholder?: string) =>
  renderToStaticMarkup(createElement(SelectMenu, { options, value, placeholder, label: "Campo", onChange: () => {} }));

describe("menu de seleção sem escolha", () => {
  it("mostra o placeholder, e não a primeira opção", () => {
    expect(render("", "Selecione")).toContain("Selecione");
    expect(render("", "Selecione")).not.toContain("Primeira");
  });

  it("mostra a opção escolhida", () => {
    expect(render("b", "Selecione")).toContain("Segunda");
  });

  it("sem placeholder, continua mostrando a primeira opção", () => {
    expect(render("")).toContain("Primeira");
  });
});
