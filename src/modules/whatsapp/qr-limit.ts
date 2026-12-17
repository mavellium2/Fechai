import { createHash, randomUUID } from "node:crypto";

export class QrSendBlocked extends Error {
  constructor(message = "Não foi possível conferir o limite do WhatsApp por QR. Tente mais tarde.") {
    super(message);
  }
}

// A mesma reserva vale no worker e na web. O relógio do Redis evita diferenças
// entre processos e o conjunto ordenado limita também os picos na virada do dia.
const reserve = `
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - 86400000)
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[2]) then return 24 end
if redis.call('ZCOUNT', KEYS[1], '(' .. (now - 60000), '+inf') >= tonumber(ARGV[1]) then return 1 end
redis.call('ZADD', KEYS[1], now, ARGV[3])
redis.call('EXPIRE', KEYS[1], 86400)
return 0
`;

function limit(raw: string | undefined, fallback: number) {
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : fallback;
}

export async function reserveQrSend(phone: string | null) {
  if (!phone) throw new QrSendBlocked();
  const key = "qr:send:" + createHash("sha256").update(phone).digest("hex");
  let result: unknown;
  try {
    const { redis } = await import("@/lib/redis");
    result = await redis.eval(reserve, 1, key, limit(process.env.WHATSAPP_QR_PER_MINUTE, 10),
      limit(process.env.WHATSAPP_QR_PER_DAY, 200), randomUUID());
  } catch {
    throw new QrSendBlocked();
  }
  if (result === 24) throw new QrSendBlocked("Limite de envios por QR nas últimas 24 horas atingido.");
  if (result === 1) throw new QrSendBlocked("Limite de envios por QR neste minuto atingido. Aguarde um minuto.");
  if (result !== 0) throw new QrSendBlocked();
}
