import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const tokenFields = new Set(["accessToken", "refreshToken"]);

function propertyName(name: ts.PropertyName) {
  const expression = ts.isComputedPropertyName(name) ? name.expression : name;
  if (ts.isIdentifier(name)) return name.text;
  if (ts.isStringLiteralLike(expression)) return expression.text;
  return undefined;
}

function inspectTokenAssignments(source: string) {
  const file = ts.createSourceFile("google.ts", source, ts.ScriptTarget.Latest, true);
  const checked = new Set<string>();
  const unsafe: string[] = [];

  function visit(node: ts.Node) {
    // O `where` do Prisma compara os valores anteriores para preservar gravações concorrentes.
    if (ts.isPropertyAssignment(node) && propertyName(node.name) === "where") return;
    if (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) {
      const field = propertyName(node.name);
      if (field && tokenFields.has(field)) {
        checked.add(field);
        const value = ts.isPropertyAssignment(node) ? node.initializer : node.name;
        const encrypted = ts.isCallExpression(value) && ts.isIdentifier(value.expression)
          && value.expression.text === "encryptSecret";
        const absent = field === "refreshToken" && value.kind === ts.SyntaxKind.NullKeyword;
        if (!encrypted && !absent) {
          const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
          unsafe.push(`${field}:${line + 1}`);
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(file);
  return { checked, unsafe };
}

describe("gravações de tokens do Google Agenda (SEG-13)", () => {
  it("usa encryptSecret para atribuir tokens no adaptador", () => {
    const source = readFileSync(new URL("../src/modules/scheduling/google.ts", import.meta.url), "utf8");
    const { checked, unsafe } = inspectTokenAssignments(source);
    expect(checked).toEqual(tokenFields);
    expect(unsafe, "Campos em claro no adaptador Google Agenda").toEqual([]);
  });

  it("detecta atribuições diretas em claro, incluindo a forma abreviada", () => {
    const { unsafe } = inspectTokenAssignments([
      'const update = { where: { accessToken, refreshToken }, data: { ["accessToken"]: token.access_token } };',
      "const create = { accessToken: encryptSecret(raw), refreshToken };",
      "const disconnected = { refreshToken: null };",
    ].join("\n"));
    expect(unsafe).toEqual(["accessToken:1", "refreshToken:2"]);
  });
});
