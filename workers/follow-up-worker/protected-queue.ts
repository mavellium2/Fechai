import { Queue, Worker, type QueueOptions, type WorkerOptions } from "bullmq";
import { logProtectedFailure } from "../../src/lib/protected-log";

/**
 * Quanto tempo a tarefa terminada fica no Redis. Sem limite, o BullMQ guarda
 * todas para sempre: as filas de segundos juntaram 2,2 milhões de registros e
 * 2,9 GB de memória até 24/12/2026.
 *
 * As concluídas saem por idade, no máximo `limit` a cada tarefa. Um limite por
 * quantidade (`count`) apagaria um acúmulo antigo de uma vez e travaria o Redis.
 * As falhas ficam mais tempo para consulta, com teto para uma queda longa.
 *
 * Vale para toda fila. O limite escrito na própria tarefa prevalece sobre este.
 */
const FINISHED_JOBS = {
  removeOnComplete: { age: 3_600, limit: 1_000 },
  removeOnFail: { age: 7 * 86_400, count: 1_000 },
} satisfies Pick<WorkerOptions, "removeOnComplete" | "removeOnFail">;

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
  }, { ...FINISHED_JOBS, ...options });
  worker.on("error", () => logProtectedFailure(`[worker ${name}] falha na execução da fila`));
  return worker;
}
