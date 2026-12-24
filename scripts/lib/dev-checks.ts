/** Regras puras do `npm run dev`: o que mudou e o que pode ser aplicado sozinho. */

/** Schema sem comentários nem alinhamento: só muda quando o client muda. */
export function schemaFingerprint(schema: string): string {
  return schema
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/\s+/g, " "))
    .filter((line) => line && !line.startsWith("//"))
    .join("\n");
}

type LockFile = { packages?: Record<string, { version?: string }> };
type Manifest = { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };

/** Dependências diretas que faltam ou estão em versão diferente da trava. */
export function outdatedPackages(
  manifest: Manifest,
  lock: LockFile,
  installedVersion: (name: string) => string | null,
): string[] {
  return Object.keys({ ...manifest.dependencies, ...manifest.devDependencies }).filter((name) => {
    const wanted = lock.packages?.[`node_modules/${name}`]?.version;
    return !wanted || installedVersion(name) !== wanted;
  });
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function isLocalDatabase(url: string | undefined): boolean {
  try {
    return LOCAL_HOSTS.has(new URL(url ?? "").hostname);
  } catch {
    return false;
  }
}

const statementsOf = (sql: string) =>
  sql
    .replace(/^\s*--.*$/gm, "")
    .split(/;\s*(?:\r?\n|$)/)
    .map((statement) => statement.trim())
    .filter(Boolean);

/** Só acrescenta: tabela, tipo, índice ou coluna nova que não exige valor das linhas atuais. */
function isAdditive(statement: string): boolean {
  if (/^CREATE (TABLE|TYPE|INDEX|UNIQUE INDEX|EXTENSION|SCHEMA)\b/i.test(statement)) return true;
  if (/^ALTER TYPE\b[\s\S]*\bADD VALUE\b/i.test(statement)) return true;
  const alter = statement.match(/^ALTER TABLE "[^"]+"\s+([\s\S]+)$/i);
  if (!alter) return false;
  return alter[1].split(/,\s*\r?\n\s*/).every((clause) => {
    if (/^ADD CONSTRAINT\b/i.test(clause)) return true;
    if (/^ALTER COLUMN "[^"]+" (SET|DROP) DEFAULT\b/i.test(clause)) return true;
    return /^ADD COLUMN\b/i.test(clause) && (!/\bNOT NULL\b/i.test(clause) || /\bDEFAULT\b/i.test(clause));
  });
}

export type SchemaSyncPlan = { statements: number; blocked: string[] };

/** Separa o que o dev aplica sozinho do que precisa de decisão de uma pessoa. */
export function planSchemaSync(sql: string): SchemaSyncPlan {
  const statements = statementsOf(sql);
  return { statements: statements.length, blocked: statements.filter((statement) => !isAdditive(statement)) };
}
