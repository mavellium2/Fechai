import { describe, expect, it } from "vitest";
import { isLocalDatabase, outdatedPackages, planSchemaSync, schemaFingerprint } from "../scripts/lib/dev-checks";

describe("servidor de desenvolvimento", () => {
  it("ignora comentário e alinhamento, mas percebe campo novo", () => {
    const base = "model A {\n  id String @id\n}";
    expect(schemaFingerprint("/// nota\nmodel A {\r\n  id    String   @id\r\n}\n")).toBe(schemaFingerprint(base));
    expect(schemaFingerprint("model A {\n  id String @id\n  x Int?\n}")).not.toBe(schemaFingerprint(base));
  });

  it("aponta pacote ausente ou em outra versão", () => {
    const lock = { packages: { "node_modules/a": { version: "1.0.0" }, "node_modules/b": { version: "2.0.0" }, "node_modules/c": { version: "3.0.0" } } };
    const installed: Record<string, string> = { a: "1.0.0", b: "1.9.0" };
    expect(outdatedPackages({ dependencies: { a: "^1", b: "^2" }, devDependencies: { c: "^3" } }, lock, (n) => installed[n] ?? null)).toEqual(["b", "c"]);
  });

  it("só reconhece banco desta máquina", () => {
    expect(isLocalDatabase("postgresql://u:p@localhost:5433/saas")).toBe(true);
    expect(isLocalDatabase("postgresql://u:p@127.0.0.1/saas")).toBe(true);
    expect(isLocalDatabase("postgresql://u:p@db.exemplo.com/saas")).toBe(false);
    expect(isLocalDatabase("postgresql://u:p@localhost.exemplo.com/saas")).toBe(false);
    expect(isLocalDatabase(undefined)).toBe(false);
  });

  it("libera o que só acrescenta", () => {
    const sql = `-- AlterTable
ALTER TABLE "Agent" ADD COLUMN     "brief" JSONB,
ADD COLUMN     "slot" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "X" (
    "id" TEXT NOT NULL,

    CONSTRAINT "X_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "X_id_idx" ON "X"("id");

-- AddForeignKey
ALTER TABLE "X" ADD CONSTRAINT "X_fk" FOREIGN KEY ("id") REFERENCES "Y"("id") ON DELETE CASCADE ON UPDATE CASCADE;
`;
    expect(planSchemaSync(sql)).toEqual({ statements: 4, blocked: [] });
    expect(planSchemaSync("-- This is an empty migration.\n")).toEqual({ statements: 0, blocked: [] });
  });

  it.each([
    'DROP TABLE "X";',
    'DROP INDEX "X_idx";',
    'ALTER TABLE "X" DROP COLUMN "a";',
    'ALTER TABLE "X" ADD COLUMN "b" TEXT,\nDROP COLUMN "a";',
    'ALTER TABLE "X" ADD COLUMN "b" TEXT NOT NULL;',
    'ALTER TABLE "X" ALTER COLUMN "a" SET DATA TYPE INTEGER;',
    'ALTER TABLE "X" ALTER COLUMN "a" SET NOT NULL;',
    'DELETE FROM "X";',
  ])("deixa para a pessoa decidir: %s", (sql) => {
    expect(planSchemaSync(sql).blocked).toHaveLength(1);
  });
});
