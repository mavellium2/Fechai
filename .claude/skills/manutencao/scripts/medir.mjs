// Mede a manutenção do código e aponta o que piorou em relação a outro commit.
//
//   node .claude/skills/manutencao/scripts/medir.mjs                 retrato atual
//   node .claude/skills/manutencao/scripts/medir.mjs --base main     só o que piorou (sai com 1)
//   node .claude/skills/manutencao/scripts/medir.mjs --ciclos        imports que fecham cada ciclo
//
// Só lê arquivos e o git. A dívida que já existe não reprova: reprova o que é
// novo acima do limite ou o que já passava do limite e cresceu.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

export const LIMITS = {
  /** Componente React fica em .tsx e carrega marcação, por isso o teto é maior. */
  functionLines: { ts: 100, tsx: 200 },
  complexity: { ts: 20, tsx: 30 },
  fileLines: 500,
  /** Folga para um import ou comentário a mais no que já era grande. Complexidade não tem folga. */
  slack: { functionLines: 5, fileLines: 10 },
};

const git = (args, input) =>
  execFileSync("git", args, { input, maxBuffer: 512 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"] });

const isSource = (file) => /^(src|workers)\/.*\.tsx?$/.test(file) && !/\.(test|spec|d)\.tsx?$/.test(file);
const lines = (buffer) => buffer.toString("utf8").split("\n").filter(Boolean);

function readWorkingTree() {
  const names = lines(git(["-c", "core.quotepath=off", "ls-files", "-co", "--exclude-standard", "src", "workers"]));
  return new Map([...new Set(names)].filter((f) => isSource(f) && existsSync(f)).map((f) => [f, readFileSync(f, "utf8")]));
}

/** Um processo só para o commit inteiro: `git show` por arquivo levaria minutos no Windows. */
function readCommit(commit) {
  const names = lines(git(["-c", "core.quotepath=off", "ls-tree", "-r", "--name-only", commit, "src", "workers"])).filter(isSource);
  const output = git(["cat-file", "--batch"], names.map((name) => `${commit}:${name}\n`).join(""));
  const files = new Map();
  let offset = 0;
  for (const name of names) {
    const headerEnd = output.indexOf(10, offset);
    const size = Number(output.subarray(offset, headerEnd).toString().split(" ")[2]);
    if (!Number.isInteger(size)) throw new Error(`Não foi possível ler ${name} em ${commit}.`);
    files.set(name, output.subarray(headerEnd + 1, headerEnd + 1 + size).toString("utf8"));
    offset = headerEnd + 1 + size + 1;
  }
  return files;
}

/** Arquivo que só mudou de pasta continua com a dívida que já tinha: compara com o nome antigo. */
function readRenames(commit) {
  const rows = lines(git(["-c", "core.quotepath=off", "diff", "--name-status", "-M", "--diff-filter=R", commit, "--", "src", "workers"]));
  return new Map(rows.map((row) => row.split("\t")).map(([, from, to]) => [to, from]));
}

const BRANCHES = new Set([
  ts.SyntaxKind.IfStatement, ts.SyntaxKind.ForStatement, ts.SyntaxKind.ForOfStatement, ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.WhileStatement, ts.SyntaxKind.DoStatement, ts.SyntaxKind.CaseClause, ts.SyntaxKind.CatchClause,
  ts.SyntaxKind.ConditionalExpression,
]);
const LOGICAL = new Set([
  ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken,
]);
const PRISMA_OPERATION = /^(find|create|update|delete|upsert|count|aggregate|groupBy)/;

/** Complexidade ciclomática da função, sem contar as funções dentro dela. */
function complexityOf(fn) {
  let total = 1;
  const visit = (node) => {
    if (node !== fn && ts.isFunctionLike(node)) return;
    if (BRANCHES.has(node.kind)) total++;
    if (ts.isBinaryExpression(node) && LOGICAL.has(node.operatorToken.kind)) total++;
    ts.forEachChild(node, visit);
  };
  visit(fn);
  return total;
}

/** Só funções com nome próprio: callback anônimo já conta nas linhas de quem o contém. */
function nameOf(fn) {
  if (fn.name) return fn.name.getText();
  let parent = fn.parent;
  while (parent && (ts.isCallExpression(parent) || ts.isParenthesizedExpression(parent))) parent = parent.parent;
  return parent && (ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent)) ? parent.name.getText() : null;
}

function resolveImport(from, specifier) {
  if (specifier.startsWith("@/")) return `src/${specifier.slice(2)}`;
  return specifier.startsWith(".") ? path.posix.join(path.posix.dirname(from), specifier) : null;
}
const moduleOf = (file) => file?.match(/^src\/modules\/([^/]+)/)?.[1] ?? null;

function measure(files) {
  const functions = new Map();
  const fileLines = new Map();
  const databaseCalls = new Map();
  const imports = new Map();

  for (const [file, text] of files) {
    const extension = file.endsWith("x") ? "tsx" : "ts";
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const lineOf = (position) => source.getLineAndCharacterOfPosition(position).line + 1;
    fileLines.set(file, text.split("\n").length);

    const addImport = (specifier) => {
      const from = moduleOf(file);
      const to = moduleOf(resolveImport(file, specifier.text));
      if (!from || !to || from === to) return;
      const key = `${from}>${to}`;
      if (!imports.has(key)) imports.set(key, []);
      imports.get(key).push(`${file}:${lineOf(specifier.getStart())} -> ${specifier.text}`);
    };

    const visit = (node) => {
      if (ts.isFunctionLike(node) && node.body) {
        const name = nameOf(node);
        if (name) {
          const start = lineOf(node.getStart());
          let key = `${file}#${name}`;
          for (let n = 2; functions.has(key); n++) key = `${file}#${name}~${n}`;
          functions.set(key, { file, name, start, extension, lines: lineOf(node.end) - start + 1, complexity: complexityOf(node) });
        }
      }
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) addImport(node.moduleSpecifier);
      if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) addImport(node.argument.literal);
      if (ts.isCallExpression(node)) {
        const [argument] = node.arguments;
        if (node.expression.kind === ts.SyntaxKind.ImportKeyword && argument && ts.isStringLiteral(argument)) addImport(argument);
        const callee = node.expression;
        if (
          file.startsWith("src/app/") && ts.isPropertyAccessExpression(callee) && PRISMA_OPERATION.test(callee.name.text) &&
          ts.isPropertyAccessExpression(callee.expression) && /^(prisma|tx|db)$/.test(callee.expression.expression.getText())
        ) databaseCalls.set(file, (databaseCalls.get(file) ?? 0) + 1);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }

  const cycles = new Map();
  for (const [key, there] of imports) {
    const [a, b] = key.split(">");
    const back = imports.get(`${b}>${a}`);
    if (a < b && back) cycles.set(`${a} <-> ${b}`, there.length <= back.length ? there : back);
  }
  return { functions, fileLines, databaseCalls, cycles };
}

const isLarge = (fn) => fn.lines > LIMITS.functionLines[fn.extension] || fn.complexity > LIMITS.complexity[fn.extension];
const describe = (fn) => `${fn.file}:${fn.start} ${fn.name} (${fn.lines} linhas, complexidade ${fn.complexity})`;
const sum = (map) => [...map.values()].reduce((total, value) => total + value, 0);

function totals({ functions, fileLines, databaseCalls, cycles }) {
  return {
    "Funções acima do limite": [...functions.values()].filter(isLarge).length,
    [`Arquivos acima de ${LIMITS.fileLines} linhas`]: [...fileLines.values()].filter((n) => n > LIMITS.fileLines).length,
    "Pares de módulos em ciclo": cycles.size,
    "Consultas ao banco em src/app": `${sum(databaseCalls)} em ${databaseCalls.size} arquivos`,
  };
}

/** Função que saiu de um arquivo para outro da mesma pasta leva a dívida que já tinha. */
function movedFrom(before, after, fn) {
  const folder = path.posix.dirname(fn.file);
  return [...before.functions].find(([key, old]) =>
    old.name === fn.name && path.posix.dirname(old.file) === folder && !after.functions.has(key))?.[1];
}

function regressions(before, after, renames) {
  const found = [];
  const oldName = (file) => (before.fileLines.has(file) ? file : renames.get(file) ?? file);
  for (const [key, fn] of after.functions) {
    if (!isLarge(fn)) continue;
    const old = before.functions.get(key.replace(fn.file, () => oldName(fn.file))) ?? movedFrom(before, after, fn);
    if (!old || !isLarge(old)) found.push(`Função acima do limite: ${describe(fn)}`);
    else if (fn.lines > old.lines + LIMITS.slack.functionLines || fn.complexity > old.complexity)
      found.push(`Função grande que cresceu: ${describe(fn)}; antes ${old.lines} linhas, complexidade ${old.complexity}`);
  }
  for (const [file, count] of after.fileLines) {
    const old = before.fileLines.get(oldName(file)) ?? 0;
    if (count > LIMITS.fileLines && (old <= LIMITS.fileLines || count > old + LIMITS.slack.fileLines)) found.push(`Arquivo grande que cresceu: ${file} (${old} -> ${count} linhas)`);
  }
  for (const [pair, imports] of after.cycles) {
    if (!before.cycles.has(pair)) found.push(`Ciclo novo entre módulos: ${pair}\n    ${imports.join("\n    ")}`);
  }
  // Dividir um arquivo de actions leva as consultas junto: só acusa se a pasta passou a ter mais.
  const byFolder = (calls) => {
    const total = new Map();
    for (const [file, count] of calls) total.set(path.posix.dirname(file), (total.get(path.posix.dirname(file)) ?? 0) + count);
    return total;
  };
  const [foldersBefore, foldersAfter] = [byFolder(before.databaseCalls), byFolder(after.databaseCalls)];
  for (const [file, count] of after.databaseCalls) {
    const old = before.databaseCalls.get(oldName(file)) ?? 0;
    const folder = path.posix.dirname(file);
    if (count > old && foldersAfter.get(folder) > (foldersBefore.get(folder) ?? 0)) found.push(`Consulta nova ao banco em src/app: ${file} (${old} -> ${count})`);
  }
  return found;
}

function main(argv) {
  process.chdir(git(["rev-parse", "--show-toplevel"]).toString().trim());
  const current = measure(readWorkingTree());

  if (argv[0] === "--base") {
    if (!argv[1]) throw new Error("Informe o commit ou a branch: --base main");
    const commit = git(["merge-base", argv[1], "HEAD"]).toString().trim();
    const previous = measure(readCommit(commit));
    const before = totals(previous);
    console.log(`Comparação com ${argv[1]} (${commit.slice(0, 8)}), antes -> agora`);
    for (const [label, value] of Object.entries(totals(current))) console.log(`  ${label}: ${before[label]} -> ${value}`);
    const found = regressions(previous, current, readRenames(commit));
    if (!found.length) return console.log("\nNada piorou.");
    console.log(`\n${found.length} ponto(s) pioraram:`);
    for (const item of found) console.log(`- ${item}`);
    process.exitCode = 1;
    return;
  }

  if (argv[0] === "--ciclos") {
    for (const [pair, imports] of [...current.cycles].sort((a, b) => a[1].length - b[1].length)) {
      console.log(`${pair}: remover ${imports.length} import(s)\n    ${imports.join("\n    ")}`);
    }
    return;
  }

  if (argv.length) throw new Error(`Opção desconhecida: ${argv[0]}. Use --base <ref> ou --ciclos.`);
  for (const [label, value] of Object.entries(totals(current))) console.log(`${label}: ${value}`);
  console.log("\nMaiores complexidades:");
  for (const fn of [...current.functions.values()].sort((a, b) => b.complexity - a.complexity).slice(0, 12)) console.log(`  ${describe(fn)}`);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 2;
}
