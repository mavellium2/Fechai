import { describe, expect, it } from "vitest";
import { pageAfterCursor, pruneDeparted } from "@/modules/crm/column-paging";

const cards = (...ids: string[]) => ids.map((id) => ({ id }));

describe("card movido sai da coluna de origem", () => {
  it("tira o card dos lotes carregados da coluna de onde ele saiu", () => {
    const loaded = cards("a", "b", "c");
    expect(pruneDeparted(loaded, { id: "b", from: "agendado" }, "agendado")).toEqual(cards("a", "c"));
  });

  it("não mexe nas outras colunas nem sem movimento", () => {
    const loaded = cards("a", "b");
    expect(pruneDeparted(loaded, { id: "b", from: "agendado" }, "compareceu")).toBe(loaded);
    expect(pruneDeparted(loaded, null, "agendado")).toBe(loaded);
    expect(pruneDeparted(loaded, { id: "z", from: "agendado" }, "agendado")).toBe(loaded);
  });
});

describe("próximo lote depois do cursor", () => {
  it("descarta o card do cursor quando ele ainda está na coluna", () => {
    expect(pageAfterCursor(cards("c", "d", "e"), "c", 2)).toEqual({ rows: cards("d", "e"), cursor: "e" });
  });

  it("não perde um lead quando o card do cursor já saiu da coluna", () => {
    // O cursor "c" foi movido: a consulta começa direto no próximo lead.
    expect(pageAfterCursor(cards("d", "e", "f"), "c", 2)).toEqual({ rows: cards("d", "e"), cursor: "e" });
  });

  it("encerra a coluna quando o lote vem incompleto", () => {
    expect(pageAfterCursor(cards("c", "d"), "c", 2)).toEqual({ rows: cards("d"), cursor: null });
  });
});
