import { describe, expect, it } from "vitest";
import { emptyCloneSelection, type CloneBlueprint, type CloneBlueprintCategory } from "@/modules/agent-intelligence/clone-policy";
import { applyFix, dropIneligibleDocuments, setItems, toggleCategory, toggleDocument, toggleRule, toggleVariable } from "@/modules/agent-intelligence/clone-selection";

const rules = {
  id: "rules", label: "Regras", description: "",
  items: [
    { id: "rules.avoid", categoryId: "rules", label: "Regras", description: "", available: true, preview: "" },
    { id: "rules.variables", categoryId: "rules", label: "Variáveis", description: "", available: true, preview: "" },
  ],
} satisfies CloneBlueprintCategory;

const blueprint = {
  categories: [rules],
  rules: ["Sem desconto", "Sem diagnóstico"],
  variables: [{ key: "cidade", description: "" }, { key: "convenio", description: "" }],
  documents: [{ id: "livre", eligible: true }, { id: "privado", eligible: false }],
} as unknown as CloneBlueprint;

describe("seleção do que vai na cópia", () => {
  it("marcar a categoria leva as listas inteiras e desmarcar limpa tudo", () => {
    const on = toggleCategory(blueprint, emptyCloneSelection(), rules);
    expect(on).toMatchObject({ items: ["rules.avoid", "rules.variables"], ruleIndices: [0, 1], variableKeys: ["cidade", "convenio"] });
    expect(toggleCategory(blueprint, on, rules)).toEqual(emptyCloneSelection());
  });

  it("tirar a última variável ou regra desmarca o item", () => {
    let selection = toggleCategory(blueprint, emptyCloneSelection(), rules);
    selection = toggleVariable(toggleVariable(selection, "cidade"), "convenio");
    expect(selection.variableKeys).toEqual([]);
    expect(selection.items).toEqual(["rules.avoid"]);
    expect(toggleRule(blueprint, toggleRule(blueprint, selection, 0), 1).items).toEqual([]);
  });

  it("completar uma categoria não desfaz a escolha já feita na lista", () => {
    const partial = toggleRule(blueprint, setItems(blueprint, emptyCloneSelection(), ["rules.avoid"], true), 0);
    expect(toggleCategory(blueprint, partial, rules).ruleIndices).toEqual([1]);
  });

  it("só leva documento liberado e larga o que deixou de valer", () => {
    expect(setItems(blueprint, emptyCloneSelection(), ["knowledge.reusableDocs"], true).documentIds).toEqual(["livre"]);
    const stale = toggleDocument(emptyCloneSelection(), "privado");
    expect(dropIneligibleDocuments(blueprint, stale)).toMatchObject({ items: [], documentIds: [] });
  });

  it("corrige a dependência sugerida pelo aviso", () => {
    const alert = { id: "x", severity: "warning" as const, title: "", detail: "", addItems: ["tools.follow_up" as const], removeItems: ["voice.speakReplies" as const] };
    const start = { ...emptyCloneSelection(), items: ["voice.speakReplies" as const] };
    expect(applyFix(blueprint, start, alert).items).toEqual(["tools.follow_up"]);
  });
});
