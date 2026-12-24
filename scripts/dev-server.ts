/**
 * Servidor de desenvolvimento que acompanha as mudanças que a recarga a quente
 * do Next não cobre: schema do Prisma e pacotes instalados.
 *
 * No Windows, o servidor aberto trava a DLL do Prisma e `prisma generate` falha
 * com EPERM. E, mesmo gerado, o client antigo continua na memória do processo.
 * Por isso a ordem é sempre: parar, preparar e subir de novo.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync, watch } from "node:fs";
import { connect } from "node:net";
import path from "node:path";
import { parse } from "dotenv";
import { isLocalDatabase, outdatedPackages, planSchemaSync, schemaFingerprint } from "./lib/dev-checks";

const ROOT = process.cwd();
const SCHEMA = path.join(ROOT, "prisma", "schema.prisma");
const LOCK = path.join(ROOT, "package-lock.json");
const NEXT = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");
const PRISMA = path.join(ROOT, "node_modules", "prisma", "build", "index.js");
const DEBOUNCE_MS = 1_000;
const MAX_CRASHES_PER_MINUTE = 3;

const say = (message: string) => process.stdout.write(`\x1b[35m[dev]\x1b[0m ${message}\n`);
const read = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : "");

function portInUse(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ port, host: "localhost" });
    const finish = (busy: boolean) => { socket.destroy(); resolve(busy); };
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
    socket.setTimeout(1_500, () => finish(false));
  });
}

function prisma(args: string[], env: NodeJS.ProcessEnv, input?: string) {
  const result = spawnSync(process.execPath, [PRISMA, ...args], { cwd: ROOT, env, input, encoding: "utf8" });
  return { ok: result.status === 0, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

function syncPackages(): void {
  const installed = (name: string) => {
    const manifest = read(path.join(ROOT, "node_modules", name, "package.json"));
    return manifest ? (JSON.parse(manifest).version as string) : null;
  };
  const outdated = outdatedPackages(JSON.parse(read(path.join(ROOT, "package.json"))), JSON.parse(read(LOCK)), installed);
  if (outdated.length === 0) return;
  say(`Instalando pacotes que mudaram: ${outdated.slice(0, 6).join(", ")}${outdated.length > 6 ? "…" : ""}`);
  const result = spawnSync("npm install --no-audit --no-fund", { cwd: ROOT, stdio: "inherit", shell: true });
  if (result.status !== 0) say("npm install falhou. Rode o comando à mão e salve o package-lock.json de novo.");
}

function syncClient(env: NodeJS.ProcessEnv): void {
  const generated = read(path.join(ROOT, "node_modules", ".prisma", "client", "schema.prisma"));
  if (schemaFingerprint(generated) === schemaFingerprint(read(SCHEMA))) return;
  say("O schema mudou. Gerando o client do Prisma…");
  const result = prisma(["generate"], env);
  if (result.ok) return;
  say(result.stderr.includes("EPERM")
    ? "O client não foi gerado: outro processo está usando o Prisma. Feche o worker ou o Prisma Studio e salve o schema de novo."
    : `O client não foi gerado:\n${result.stderr.trim()}`);
}

/** Aplica só o que acrescenta, e só em banco local. O resto vira aviso. */
async function syncDatabase(env: NodeJS.ProcessEnv): Promise<void> {
  const url = env.DATABASE_URL ?? parse(read(path.join(ROOT, ".env"))).DATABASE_URL;
  if (env.DEV_DB_SYNC === "0" || !isLocalDatabase(url)) return;
  if (!(await portInUse(Number(new URL(url!).port || 5432)))) {
    say("O banco local está desligado. Abra o Docker e rode: npm run db:up");
    return;
  }
  const dbEnv = { ...env, DATABASE_URL: url };
  const diff = prisma(["migrate", "diff", "--from-schema-datasource", SCHEMA, "--to-schema-datamodel", SCHEMA, "--script"], dbEnv);
  if (!diff.ok) { say(`Não consegui comparar o banco com o schema:\n${diff.stderr.trim()}`); return; }
  const plan = planSchemaSync(diff.stdout);
  if (plan.statements === 0) return;
  if (plan.blocked.length > 0) {
    say(`O banco local está atrás do schema, e ${plan.blocked.length} mudança(s) precisam da sua decisão:`);
    for (const statement of plan.blocked.slice(0, 5)) say(`  ${statement.split(/\r?\n/)[0]}`);
    say("Nada foi aplicado. Confira e rode: npm run db:push");
    return;
  }
  const applied = prisma(["db", "execute", "--stdin", "--schema", SCHEMA], dbEnv, `BEGIN;\n${diff.stdout}\nCOMMIT;`);
  say(applied.ok ? `Banco local atualizado (${plan.statements} comando(s), sem remover nada).` : `O banco não foi atualizado:\n${applied.stderr.trim()}`);
}

export async function runDevServer(port: number, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  if (await portInUse(port)) {
    say(`A porta ${port} já está em uso. Feche o outro servidor antes de abrir este.`);
    process.exitCode = 1;
    return;
  }

  let child: ChildProcess | null = null;
  let busy = false;
  let pending = false;
  let closing = false;
  let crashes: number[] = [];
  let applied = { schema: "", lock: "" };

  const stop = () => new Promise<void>((resolve) => {
    const current = child;
    child = null;
    if (!current?.pid || current.exitCode !== null) return resolve();
    current.once("exit", () => resolve());
    // No Windows, encerrar só o pai deixa o servidor do Next órfão na porta.
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(current.pid), "/T", "/F"], { stdio: "ignore" });
    else current.kill("SIGTERM");
  });

  const start = () => {
    const next = spawn(process.execPath, [NEXT, "dev", "-p", String(port)], { cwd: ROOT, env, stdio: "inherit" });
    child = next;
    next.once("exit", (code) => {
      if (child !== next || closing) return;
      child = null;
      if (!code) { process.exit(0); }
      crashes = [...crashes.filter((at) => Date.now() - at < 60_000), Date.now()];
      if (crashes.length > MAX_CRASHES_PER_MINUTE) {
        say("O servidor caiu várias vezes seguidas. Corrija o erro acima e rode npm run dev de novo.");
        process.exit(1);
      }
      say("O servidor caiu. Subindo de novo…");
      start();
    });
  };

  const prepare = async () => {
    syncPackages();
    syncClient(env);
    await syncDatabase(env);
    applied = { schema: schemaFingerprint(read(SCHEMA)), lock: read(LOCK) };
  };

  const refresh = async () => {
    if (busy) { pending = true; return; }
    const schemaChanged = schemaFingerprint(read(SCHEMA)) !== applied.schema;
    if (!schemaChanged && read(LOCK) === applied.lock) return;
    busy = true;
    try {
      const check = schemaChanged ? prisma(["validate"], env) : null;
      if (check && !check.ok) {
        say(`O schema tem um erro. O servidor continua no ar com a versão anterior:\n${check.stderr.trim()}`);
        return;
      }
      say("Schema ou pacotes mudaram. Reiniciando o servidor…");
      await stop();
      await prepare();
      if (!closing) start();
    } finally {
      busy = false;
      if (pending) { pending = false; void refresh(); }
    }
  };

  let timer: NodeJS.Timeout | undefined;
  // Observa as pastas: editores e o git trocam o arquivo inteiro, e um observador
  // preso ao arquivo antigo deixaria de avisar.
  const observe = (file: string) => watch(path.dirname(file), (_event, name) => {
    if (name !== path.basename(file)) return;
    clearTimeout(timer);
    timer = setTimeout(() => void refresh(), DEBOUNCE_MS);
  });

  const close = () => {
    if (closing) return;
    closing = true;
    void stop().then(() => process.exit(0));
  };
  process.on("SIGINT", close);
  process.on("SIGTERM", close);

  await prepare();
  observe(SCHEMA);
  observe(LOCK);
  start();
}
