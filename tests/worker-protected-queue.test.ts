import type { WorkerOptions } from "bullmq";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createProtectedQueue, createProtectedWorker } from "../workers/follow-up-worker/protected-queue";

const mocks = vi.hoisted(() => ({
  registerProcessor: vi.fn<(run: () => Promise<unknown>, options: WorkerOptions) => void>(),
}));

vi.mock("bullmq", async () => {
  const { EventEmitter } = await import("node:events");
  return {
    Queue: class extends EventEmitter {},
    Worker: class extends EventEmitter {
      constructor(_name: string, run: () => Promise<unknown>, options: WorkerOptions) {
        super();
        mocks.registerProcessor(run, options);
      }
    },
  };
});

const syntheticProviderError = new Error("5511999990000: comentário sintético de consulta");
const options = { connection: { host: "localhost" } };
const queueName = "appointment-reminders";

afterEach(() => vi.restoreAllMocks());

describe("proteção de erros nas filas", () => {
  it("registra apenas o nome fixo da fila e a operação para falhas de infraestrutura", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const queue = createProtectedQueue(queueName, options);
    const worker = createProtectedWorker(queueName, async () => undefined, options);

    queue.emit("error", syntheticProviderError);
    worker.emit("error", syntheticProviderError);

    expect(log.mock.calls).toEqual([
      ["[worker appointment-reminders] falha na fila"],
      ["[worker appointment-reminders] falha na execução da fila"],
    ]);
  });

  it("entrega ao BullMQ uma falha sem a mensagem, a causa ou a pilha original do provedor", async () => {
    const run = vi.fn()
      .mockRejectedValueOnce(syntheticProviderError)
      .mockResolvedValueOnce({ scanned: 1, sent: 1 });
    createProtectedWorker(queueName, run, options);
    const processor = mocks.registerProcessor.mock.lastCall![0];

    const error = await processor().catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(Error);
    expect(error).toEqual(new Error("[worker appointment-reminders] job falhou"));
    expect((error as Error).cause).toBeUndefined();
    expect((error as Error).stack).not.toContain(syntheticProviderError.message);
    await expect(processor()).resolves.toEqual({ scanned: 1, sent: 1 });
  });
});

describe("tarefas terminadas no Redis", () => {
  const given = (extra: Partial<WorkerOptions> = {}) => {
    createProtectedWorker(queueName, async () => undefined, { ...options, ...extra });
    return mocks.registerProcessor.mock.lastCall![1];
  };

  it("toda fila apaga as concluídas por idade, em lotes, e as falhas depois", () => {
    const { removeOnComplete, removeOnFail, connection } = given();
    expect(connection).toBe(options.connection);
    // Por quantidade, um acúmulo antigo sairia de uma vez e travaria o Redis.
    expect(removeOnComplete).toEqual({ age: 3_600, limit: 1_000 });
    expect(removeOnFail).toEqual({ age: 604_800, count: 1_000 });
  });

  it("uma fila pode pedir outro limite", () => {
    expect(given({ removeOnComplete: { count: 7 } }).removeOnComplete).toEqual({ count: 7 });
  });
});
