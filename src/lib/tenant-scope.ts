import { Prisma } from "@prisma/client";

/**
 * Escopo obrigatório por conta (SEG-02, ADR-006).
 *
 * Toda operação num modelo que tem `tenantId` precisa dizer de que conta ela é:
 * `tenantId` no `where` (ou chave composta que comece por ele, como
 * `tenantId_id`) e no `data` de quem cria. A extensão do client
 * (`lib/prisma.ts`) chama `enforceTenantScope` antes de cada consulta.
 *
 * Quem lê várias contas por natureza (worker, webhooks, login, admin, scripts)
 * roda dentro de `systemScope`, que é a saída explícita e com motivo.
 *
 * Modos (`TENANT_SCOPE_GUARD`):
 * - `throw`: recusa a consulta. Padrão nos testes, onde a suíte com duas contas
 *   no banco pega qualquer consulta sem escopo.
 * - `log`: deixa passar e registra uma linha por modelo, operação e ponto do
 *   código por hora, sem dados. Padrão no desenvolvimento e em produção: é o
 *   inventário do que falta escopar (procure `[tenant-scope]` nos logs). Quando
 *   ele zerar, produção passa a `throw`.
 * - `off`: não confere. Só por escolha explícita (`TENANT_SCOPE_GUARD=off`).
 *
 * Modelos filhos sem `tenantId` próprio (`Message`, `BroadcastRecipient`,
 * `WhatsappHistoryRecoveryItem`) ficam fora desta regra: quem os protege é a
 * suíte de integração, que tenta ler e alterar ids de outra conta.
 */

export type TenantScopeMode = "throw" | "log" | "off";

export class TenantScopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TenantScopeError";
  }
}

type SystemStore = { reason: string };

type Storage<T> = { run<R>(store: T, fn: () => R): R; getStore(): T | undefined };

/**
 * `AsyncLocalStorage` sem `import "node:async_hooks"`: componentes client que
 * importam um módulo com Prisma (só para uma função pura) puxam este arquivo
 * para o pacote do navegador, e o Turbopack recusa módulo do Node ali. No
 * servidor vem do global que o Next define ou de `process.getBuiltinModule`
 * (Node 22, testes e worker); no navegador nada disso existe e a trava nunca
 * roda (o Prisma do navegador não faz consulta).
 */
function createStorage<T>(): Storage<T> {
  const fromGlobal = (globalThis as { AsyncLocalStorage?: new () => Storage<T> }).AsyncLocalStorage;
  const builtin = typeof process !== "undefined" && typeof process.getBuiltinModule === "function"
    ? (process.getBuiltinModule("node:async_hooks") as { AsyncLocalStorage?: new () => Storage<T> } | undefined)?.AsyncLocalStorage
    : undefined;
  const Ctor = fromGlobal ?? builtin;
  if (Ctor) return new Ctor();
  return { run: (_store, fn) => fn(), getStore: () => undefined };
}

// O Prisma reutiliza o client em desenvolvimento. As rotas do Next podem
// carregar cópias deste módulo, que precisam ler o mesmo contexto assíncrono.
const scopeRuntime = globalThis as { fechaiTenantSystemStorage?: Storage<SystemStore> };
const systemStorage = typeof window === "undefined"
  ? (scopeRuntime.fechaiTenantSystemStorage ??= createStorage<SystemStore>())
  : createStorage<SystemStore>();
let systemProcess: string | null = null;

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return typeof value === "object" && value !== null && typeof (value as { then?: unknown }).then === "function";
}

/**
 * Roda `fn` como sistema: as consultas dentro dela (e das continuações
 * assíncronas que ela criar) não precisam de `tenantId`. O motivo é só para
 * quem lê o código e para o log.
 *
 * A consulta do Prisma é preguiçosa: só executa quando alguém chama `.then`
 * (o `await` de quem chamou). Por isso o `.then` é chamado aqui dentro, e quem
 * chama recebe uma Promise comum que já está rodando no escopo de sistema.
 */
export function systemScope<T>(reason: string, fn: () => T): T {
  return systemStorage.run({ reason }, () => {
    const result = fn();
    return (isThenable(result) ? result.then((value) => value) : result) as T;
  });
}

/**
 * O mesmo client, com cada operação rodando como sistema. Para scripts e para a
 * preparação de dados dos testes de integração, que escrevem direto em várias
 * contas; o código do app continua usando o client com a conferência.
 */
export function systemClient<C extends object>(client: C, reason = "sistema"): C {
  const wrapPromise = (promise: unknown) => {
    if (!isThenable(promise)) return promise;
    const lazy = promise as PromiseLike<unknown> & { catch?: unknown; finally?: unknown };
    const then = lazy.then.bind(lazy);
    // Mantém o objeto do Prisma (que o `$transaction([...])` reconhece) e só
    // faz a execução acontecer dentro do escopo de sistema.
    Object.assign(lazy, {
      then: (ok?: (v: unknown) => unknown, fail?: (e: unknown) => unknown) =>
        systemStorage.run({ reason }, () => then(ok, fail)),
      catch: (fail?: (e: unknown) => unknown) => systemStorage.run({ reason }, () => then(undefined, fail)),
      finally: (done?: () => void) =>
        systemStorage.run({ reason }, () =>
          then(
            (value) => { done?.(); return value; },
            (error) => { done?.(); throw error; },
          )),
    });
    return lazy;
  };
  const wrapDelegate = (delegate: object) =>
    new Proxy(delegate, {
      get(target, method, receiver) {
        const value = Reflect.get(target, method, receiver);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) => wrapPromise(systemStorage.run({ reason }, () => value.apply(target, args)));
      },
    });
  const delegates = new Set(Prisma.dmmf.datamodel.models.map((model) => model.name[0].toLowerCase() + model.name.slice(1)));
  return new Proxy(client, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (prop === "$transaction" && typeof value === "function") {
        return (...args: unknown[]) => systemScope(reason, () => value.apply(target, args));
      }
      // Só os delegates de modelo; o resto do client (internos do Prisma) passa intacto.
      if (typeof prop !== "string" || !delegates.has(prop) || value === null || typeof value !== "object") return value;
      return wrapDelegate(value as object);
    },
  });
}

/**
 * Marca o processo inteiro como sistema. Só para processos que por definição
 * leem todas as contas, como o worker. Não usar no web.
 */
export function markSystemProcess(name: string): void {
  systemProcess = name;
}

export function inSystemScope(): boolean {
  return systemProcess !== null || systemStorage.getStore() !== undefined;
}

let cachedModels: ReadonlySet<string> | null = null;

/** Modelos do schema que têm `tenantId`. Sai do DMMF: modelo novo entra sozinho. */
export function tenantScopedModels(): ReadonlySet<string> {
  if (!cachedModels) {
    cachedModels = new Set(
      Prisma.dmmf.datamodel.models
        .filter((model) => model.fields.some((field) => field.name === "tenantId"))
        .map((model) => model.name),
    );
  }
  return cachedModels;
}

export function tenantScopeMode(env: NodeJS.ProcessEnv = process.env): TenantScopeMode {
  const raw = env.TENANT_SCOPE_GUARD?.trim().toLowerCase();
  if (raw === "throw" || raw === "log" || raw === "off") return raw;
  if (env.VITEST || env.NODE_ENV === "test") return "throw";
  // Produção também registra (SEG-02): é o inventário que libera o `throw` lá.
  return "log";
}

const WHERE_OPERATIONS = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "delete",
  "deleteMany",
  "count",
  "aggregate",
  "groupBy",
  "upsert",
]);

const CREATE_OPERATIONS = new Set(["create", "createMany", "createManyAndReturn"]);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * O `where` diz de que conta é? Vale `tenantId` (qualquer valor que não seja
 * `undefined`, que o Prisma ignora), chave composta `tenantId_*`, um item do
 * `AND` com escopo ou um `OR` em que todos os ramos têm escopo.
 *
 * Filtrar só pela relação (`conversation: { tenantId }`) num modelo que tem
 * `tenantId` próprio não conta: o campo existe para isso.
 */
export function whereHasTenant(where: unknown): boolean {
  if (!isObject(where)) return false;
  if (where.tenantId !== undefined) return true;
  for (const [key, value] of Object.entries(where)) {
    if (key.startsWith("tenantId_") && isObject(value) && value.tenantId !== undefined) return true;
  }
  const and = where.AND;
  if (Array.isArray(and) ? and.some(whereHasTenant) : whereHasTenant(and)) return true;
  const or = where.OR;
  return Array.isArray(or) && or.length > 0 && or.every(whereHasTenant);
}

function dataHasTenant(data: unknown): boolean {
  if (Array.isArray(data)) return data.length > 0 && data.every(dataHasTenant);
  if (!isObject(data)) return false;
  return data.tenantId !== undefined || data.tenant !== undefined;
}

/** O que falta para a operação ter escopo, ou `null` quando está tudo certo. */
export function tenantScopeProblem(model: string | undefined, operation: string, args: unknown): string | null {
  if (!model || !tenantScopedModels().has(model)) return null;
  const input = isObject(args) ? args : {};
  if (CREATE_OPERATIONS.has(operation)) return dataHasTenant(input.data) ? null : "data sem tenantId";
  if (WHERE_OPERATIONS.has(operation)) return whereHasTenant(input.where) ? null : "where sem tenantId";
  return null;
}

const LOG_EVERY_MS = 60 * 60 * 1000;
const lastLogged = new Map<string, number>();

/** Chamada pela extensão do client antes de cada operação de modelo. */
export function enforceTenantScope(model: string | undefined, operation: string, args: unknown): void {
  const mode = tenantScopeMode();
  if (mode === "off" || inSystemScope()) return;
  const problem = tenantScopeProblem(model, operation, args);
  if (!problem) return;

  const message = `[tenant-scope] ${model}.${operation}: ${problem}. Inclua o tenantId ou use systemScope().`;
  if (mode === "throw") {
    const origin = callSite();
    throw new TenantScopeError(origin ? `${message} Em: ${origin}` : message);
  }

  // Por ponto do código: o inventário precisa de cada lugar, não só do primeiro
  // que caiu naquela hora para o mesmo modelo e operação.
  const origin = callSite();
  const key = `${model}.${operation}@${origin ?? "?"}`;
  const now = Date.now();
  if ((lastLogged.get(key) ?? 0) + LOG_EVERY_MS > now) return;
  if (lastLogged.size > 1_000) lastLogged.clear();
  lastLogged.set(key, now);
  console.warn(origin ? `${message} Em: ${origin}` : message);
}

/** Primeiras linhas do app na pilha (sem node_modules nem este arquivo), para achar a consulta. */
function callSite(): string | null {
  const frames = (new Error().stack ?? "").split("\n").slice(1).map((line) => line.trim());
  const app = frames.filter(
    (line) => !line.includes("node_modules") && !line.includes("tenant-scope") && !line.includes("node:internal"),
  );
  return app.length ? app.slice(0, 3).join(" ← ") : null;
}
