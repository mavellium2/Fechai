import Redis from "ioredis";
import { logProtectedFailure } from "./protected-log";

// Singleton — mesmo padrão do prisma.ts (evita múltiplas conexões em dev/hot reload).
const globalForRedis = globalThis as unknown as { redis?: Redis };

function createRedis() {
  return new Redis(process.env.REDIS_URL ?? "redis://localhost:6379")
    .on("error", () => logProtectedFailure("[redis] falha na conexão ou no cliente"));
}

export const redis = globalForRedis.redis ?? createRedis();

if (process.env.NODE_ENV !== "production") globalForRedis.redis = redis;
