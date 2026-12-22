import { describe, expect, it } from "vitest";
import { MAX_CONTACT_IMPORT, parseContactRows } from "@/modules/contacts/import";

const rows = (...values: Record<string, unknown>[]) => values.map((value, i) => ({ row: i + 2, value }));

describe("importação de contatos por planilha", () => {
  it("aceita telefone em formato livre, número do Excel e cabeçalhos conhecidos", () => {
    const result = parseContactRows(rows(
      { nome: " Ana  Souza ", telefone: "(11) 98765-4321" },
      { nome: "Bia", telefone: 11987650000 },
      { nome: "Caio", telefone: "+55 21 3333-4444" },
    ));
    expect(result.contacts).toEqual([
      { row: 2, name: "Ana Souza", phone: "5511987654321" },
      { row: 3, name: "Bia", phone: "5511987650000" },
      { row: 4, name: "Caio", phone: "552133334444" },
    ]);
    expect(result.issues).toEqual([]);
  });

  it("aponta a linha de cada problema sem derrubar as demais", () => {
    const result = parseContactRows(rows(
      { nome: "Ana", telefone: "123" },
      { nome: "", telefone: "11987654321" },
      { nome: "Bia", telefone: "11987654321" },
    ));
    expect(result.contacts.map((c) => c.name)).toEqual(["Bia"]);
    expect(result.issues.map((i) => i.row)).toEqual([2, 3]);
  });

  it("ignora repetidos, inclusive o mesmo celular com e sem o nono dígito", () => {
    const result = parseContactRows(rows(
      { nome: "Ana", telefone: "11987654321" },
      { nome: "Ana de novo", telefone: "1187654321" },
      { nome: "Ana", telefone: "(11) 98765-4321" },
    ));
    expect(result.contacts).toHaveLength(1);
    expect(result.duplicates).toBe(2);
  });

  it("não conta linhas em branco e recusa arquivo sem as colunas ou acima do limite", () => {
    expect(parseContactRows(rows({ nome: "Ana", telefone: "11987654321" }, { nome: "", telefone: "" })).total).toBe(1);
    expect(() => parseContactRows(rows({ nome: "Ana", cidade: "SP" }))).toThrow(/colunas/);
    expect(() => parseContactRows([])).toThrow(/vazio/);
    const many = Array.from({ length: MAX_CONTACT_IMPORT + 1 }, (_, i) => ({ nome: `P${i}`, telefone: "11987654321" }));
    expect(() => parseContactRows(rows(...many))).toThrow(/limite/);
  });
});
