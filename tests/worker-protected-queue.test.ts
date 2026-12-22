import { afterEach, describe, expect, it, vi } from "vitest";
import { createProtectedQueue, createProtectedWorker } from "../workers/follow-up-worker/protected-queue";

const mocks = vi.hoisted(() => ({
  registerProcessor: vi.fn<(run: () => Promise<unknown>) => void>(),
}));

vi.mock("bullmq", async () => {
  const { EventEmitter } = await import("node:events");
  return {
    Queue: class extends EventEmitter {},
    Worker: class extends EventEmitter {
      constructor(_name: string, run: () => Promise<unknown>) {
        super();
        mocks.registerProcessor(run);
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
