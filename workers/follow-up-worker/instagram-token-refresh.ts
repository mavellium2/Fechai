import type { ConnectionOptions } from "bullmq";
import { createProtectedQueue, createProtectedWorker } from "./protected-queue";
import { refreshExpiringTokens } from "../../src/modules/instagram/connection";
import { logProtectedFailure } from "../../src/lib/protected-log";

/** Instagram: o acesso vale 60 dias; renova o que vence em até 10 (uma vez por dia). */
export async function scheduleInstagramTokenRefresh(connection: ConnectionOptions) {
  const instagramQueue = createProtectedQueue("instagram-token-refresh", { connection });
  await instagramQueue.setGlobalConcurrency(1);
  await instagramQueue.upsertJobScheduler(
    "instagram-token-refresh-daily", { pattern: "30 7 * * *", tz: "UTC" },
    { name: "instagram-token-refresh", opts: { attempts: 3, backoff: { type: "exponential", delay: 60_000 }, removeOnComplete: 7, removeOnFail: 14 } },
  );
  const instagramWorker = createProtectedWorker("instagram-token-refresh", async () => {
    const result = await refreshExpiringTokens();
    if (result.checked) console.log(`[instagram] tokens verificados=${result.checked} renovados=${result.refreshed} falhas=${result.failed}`);
    return result;
  }, { connection, concurrency: 1 });
  instagramWorker.on("failed", () => logProtectedFailure("[instagram] renovação de tokens falhou"));
}
