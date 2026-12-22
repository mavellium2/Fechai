import { Queue, Worker, type QueueOptions, type WorkerOptions } from "bullmq";
import { logProtectedFailure } from "../../src/lib/protected-log";

export function createProtectedQueue(name: string, options: QueueOptions) {
  const queue = new Queue(name, options);
  // Sem listener, o BullMQ imprime o erro original ao falhar a emissão.
  queue.on("error", () => logProtectedFailure(`[worker ${name}] falha na fila`));
  return queue;
}

export function createProtectedWorker<Result>(name: string, run: () => Promise<Result>, options: WorkerOptions) {
  const worker = new Worker<unknown, Result>(name, async () => {
    try {
      return await run();
    } catch {
      // BullMQ grava a mensagem e a pilha da falha em Redis. Preserva o retry
      // sem passar adiante a resposta ou o erro bruto de quem processou o job.
      throw new Error(`[worker ${name}] job falhou`);
    }
  }, options);
  worker.on("error", () => logProtectedFailure(`[worker ${name}] falha na execução da fila`));
  return worker;
}
