import { prisma } from "@/lib/prisma";
import { logProtectedFailure } from "@/lib/protected-log";
import { estimateDeepSeekCost, hasDeepSeekPrice, isDeepSeekUrl } from "./deepseek-price";
import type { LlmUsage, ProviderKey } from "./types";

/**
 * Consumo de tokens por provedor de IA, para /admin/configuracoes/modelos-de-ia.
 *
 * Três fontes bem diferentes, cada uma com sua honestidade:
 *
 * 1. **Uso real, a partir de agora** (`AiUsageDaily`, gravado por
 *    `recordUsage` a cada resposta bem-sucedida do orquestrador). Preciso e
 *    atribuído ao provedor que DE FATO respondeu — inclusive quando foi um
 *    fallback (Gemini → Grok → Groq).
 * 2. **Teto real, só a Groq** (`recordRateLimitHeaders`, cache em memória do
 *    último header lido). A Groq devolve `x-ratelimit-limit-tokens` /
 *    `x-ratelimit-remaining-tokens` em toda chamada — teto verdadeiro do
 *    plano, sem precisar de credencial extra. OpenAI e xAI têm APIs de
 *    uso/billing, mas exigem uma segunda chave mais privilegiada (Admin key /
 *    Management key) que o projeto não tem hoje — por isso mostram tokens sem
 *    %. O Gemini (5 dos 8 modelos do catálogo) não expõe cota nenhuma sem uma
 *    integração OAuth/conta-de-serviço do Google Cloud à parte — por isso
 *    nunca aparece com %, só o aviso de "não é possível identificar".
 * 3. **Estimativa retroativa** (`estimateHistoricalTokens`): antes desta
 *    instrumentação, nenhuma mensagem grava qual provedor a gerou — e existe
 *    fallback automático silencioso, então mesmo sabendo "qual era o modelo
 *    ativo" numa data não dá pra saber quem respondeu de verdade. A única
 *    aproximação possível é contar TODO o histórico de mensagens `assistant`
 *    e atribuir ao provedor ativo HOJE — sabidamente errado quando houve troca
 *    de modelo, mas é o único número que os dados sustentam. Nunca gravado
 *    como se fosse `AiUsageDaily` real (corromperia a série por dia) — só
 *    somado por cima, à parte, e rotulado como estimativa em todo lugar que
 *    aparece.
 */

const CHARS_PER_TOKEN = 4; // aproximação padrão (não é medição — é heurística)
const HISTORICAL_CACHE_TTL_MS = 10 * 60_000; // recalcular full scan a cada carregamento seria caro à toa

function startOfUtcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/** Começo dos últimos 30 dias, hoje incluído: a janela da aba Uso e do gasto por cliente. */
export function last30Days(now: Date): Date {
  return new Date(startOfUtcDay(now).getTime() - 29 * 86_400_000);
}

/**
 * Grava o consumo de uma chamada bem-sucedida: no total da plataforma e na conta
 * do cliente. `tenantId` é obrigatório para que toda chamada nova diga de quem é
 * o gasto; `null` é uso da própria plataforma (o teste de modelo do admin).
 *
 * Fire-and-forget por design — quem chama nunca deve `await` isso de um jeito
 * que travaria o turno do agente; ver uso em `model-chain.ts` (`.catch(() => {})`).
 */
export async function recordUsage(provider: ProviderKey, usage: LlmUsage | undefined, tenantId: string | null): Promise<void> {
  if (!usage) return;
  const day = startOfUtcDay(new Date());
  const costMicros = usage.costMicros ?? 0;
  const costedTokens = usage.costMicros === undefined ? 0 : usage.totalTokens;
  const first = {
    provider,
    day,
    promptTokens: usage.promptTokens,
    completionTokens: usage.completionTokens,
    totalTokens: usage.totalTokens,
    requests: 1,
    costMicros,
    costedTokens,
  };
  const more = {
    promptTokens: { increment: usage.promptTokens },
    completionTokens: { increment: usage.completionTokens },
    totalTokens: { increment: usage.totalTokens },
    requests: { increment: 1 },
    costMicros: { increment: costMicros },
    costedTokens: { increment: costedTokens },
  };
  // Sem transação de propósito: a falha de um lado (conta excluída no meio da
  // resposta) não pode apagar o gasto do outro.
  await Promise.all([
    prisma.aiUsageDaily.upsert({ where: { provider_day: { provider, day } }, create: first, update: more }),
    tenantId === null
      ? undefined
      : prisma.aiTenantUsageDaily.upsert({
          where: { tenantId_day_provider: { tenantId, day, provider } },
          create: { tenantId, ...first },
          update: more,
        }),
  ]);
}

/**
 * Cota corrente por rate-limit headers — só um snapshot em memória do último
 * lido, não persistido: o dado só é útil "agora" (a Groq manda de novo na
 * próxima chamada, então não precisa sobreviver a um restart do processo).
 */
type RateLimitSnapshot = { limitTokens: number; remainingTokens: number; readAt: number };
const rateLimitCache = new Map<ProviderKey, RateLimitSnapshot>();

/**
 * Lê headers de rate-limit de uma resposta de chat completion, quando
 * existem. Hoje só a Groq é tratada como confiável o bastante pra virar %
 * (ver o cabeçalho do arquivo) — OpenAI/xAI usam o mesmo formato de header,
 * então ler os três é barato e vira a base pronta se decidirmos habilitar %
 * pra eles depois; por ora só a Groq é lida pelo `getUsageOverview`.
 */
export function recordRateLimitHeaders(provider: ProviderKey, headers: Headers): void {
  const limitTokens = Number(headers.get("x-ratelimit-limit-tokens"));
  const remainingTokens = Number(headers.get("x-ratelimit-remaining-tokens"));
  if (!Number.isFinite(limitTokens) || limitTokens <= 0 || !Number.isFinite(remainingTokens)) return;
  rateLimitCache.set(provider, { limitTokens, remainingTokens, readAt: Date.now() });
}

let historicalCache: { estimate: number; expiresAt: number } | null = null;

/**
 * Estimativa grosseira de tokens já gerados ANTES desta instrumentação: soma
 * o tamanho de todo o histórico de mensagens `assistant` (aproximação de
 * ~4 caracteres por token) e devolve como um único número — atribuído, na UI,
 * ao provedor ativo hoje. Sem índice em `role` (schema atual), então é um
 * sequential scan; cacheado em memória porque é leitura de página admin, não
 * hot path de usuário, e o número não muda rápido o bastante pra justificar
 * recalcular a cada carregamento.
 */
export async function estimateHistoricalTokens(): Promise<number> {
  if (historicalCache && historicalCache.expiresAt > Date.now()) return historicalCache.estimate;

  let estimate = 0;
  try {
    const rows = await prisma.$queryRaw<{ total: bigint | null }[]>`
      SELECT SUM(LENGTH(content))::bigint AS total FROM "Message" WHERE role = 'assistant'
    `;
    const totalChars = Number(rows[0]?.total ?? 0);
    estimate = Math.round(totalChars / CHARS_PER_TOKEN);
  } catch {
    logProtectedFailure("[ai/usage] falha ao estimar uso histórico");
  }

  historicalCache = { estimate, expiresAt: Date.now() + HISTORICAL_CACHE_TTL_MS };
  return estimate;
}

export type ProviderUsage = {
  provider: ProviderKey;
  /** Tokens reais gravados hoje (dia UTC corrente), via `recordUsage`. */
  tokensToday: number;
  /** Tokens reais gravados nos últimos 30 dias. */
  tokensLast30Days: number;
  /**
   * `null` = sem teto conhecido pra este provedor (Gemini: nunca; OpenAI/xAI:
   * não nesta entrega — precisariam de uma credencial admin/management extra).
   * Só a Groq preenche, e só quando já houve pelo menos uma chamada recente
   * (o teto vem do header da última resposta, não de um valor fixo).
   */
  percentUsed: number | null;
  /** Motivo de `percentUsed` ser `null`, pra UI decidir a mensagem certa. Nulo = nada a dizer. */
  noQuotaReason: "not_supported" | "no_admin_key" | "no_recent_call" | null;
};

const NO_QUOTA_REASON: Record<ProviderKey, "not_supported" | "no_admin_key" | null> = {
  gemini: "not_supported",
  openai: "no_admin_key",
  grok: "no_admin_key",
  groq: "no_admin_key", // sobrescrito abaixo quando há snapshot de header
  // Provedor cadastrado pelo admin: serviço pago por saldo, sem cota a mostrar
  // (o saldo da DeepSeek vem de `balance.ts`).
  custom: null,
};

/**
 * Env var da CHAVE do provedor — não do modelo. Fonte única (a página e o
 * painel client leem daqui) porque vários modelos do catálogo (`AI_MODELS`)
 * dividem a mesma chave de provedor: 5 dos 8 modelos são Gemini.
 */
export const PROVIDER_ENV_KEY: Record<ProviderKey, string> = {
  gemini: "GEMINI_API_KEY",
  openai: "OPENAI_API_KEY",
  grok: "XAI_API_KEY",
  groq: "GROQ_API_KEY",
  // Provedor customizado não tem env var — a chave vem sempre do banco.
  custom: "",
};

export type DailyUsage = {
  /** Meia-noite UTC do dia, em ISO. */
  day: string;
  tokens: number;
  requests: number;
  /** Quem respondeu no dia, do maior para o menor. */
  providers: { provider: string; tokens: number }[];
  /** Gasto na DeepSeek, em milionésimos de dólar. Nulo quando não há como saber. */
  costMicros: number | null;
  /** Parte do valor foi estimada, porque os tokens foram gravados sem custo. */
  costEstimated: boolean;
};

type UsageRow = {
  provider: string;
  day: Date;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  requests: number;
  costMicros: number;
  costedTokens: number;
};

/**
 * Gasto do dia: o que foi calculado nas chamadas mais uma estimativa do que ficou
 * sem custo. Só estima quando `model` diz com certeza de quem são esses tokens.
 */
function dayCost(rows: UsageRow[], model: string | null): Pick<DailyUsage, "costMicros" | "costEstimated"> {
  const row = rows.find((r) => r.provider === "custom");
  // Sem chamada à DeepSeek no dia, o gasto é zero, desde que ela esteja em uso.
  if (!row) return { costMicros: model ? 0 : null, costEstimated: false };
  const pending = Math.max(0, row.totalTokens - row.costedTokens) / row.totalTokens;
  if (pending > 0 && model) {
    const estimate = estimateDeepSeekCost(model, row.promptTokens * pending, row.completionTokens * pending);
    return { costMicros: row.costMicros + estimate, costEstimated: true };
  }
  return { costMicros: row.costedTokens > 0 ? row.costMicros : null, costEstimated: false };
}

/** Modelo da DeepSeek por trás de todo o uso "custom", se for o único serviço cadastrado. */
async function onlyDeepSeekModel(): Promise<string | null> {
  const rows = await prisma.aiCredential.findMany({ where: { provider: "custom" }, select: { baseUrl: true, modelId: true } });
  const models = new Set(rows.map((row) => row.modelId));
  const model = rows[0]?.modelId ?? null;
  return models.size === 1 && rows.every((row) => isDeepSeekUrl(row.baseUrl)) && hasDeepSeekPrice(model) ? model : null;
}

/** Um item por dia da janela, do mais antigo a hoje; dia sem uso entra zerado. */
export function dailyUsage(rows: UsageRow[], since: Date, days: number, model: string | null = null): DailyUsage[] {
  return Array.from({ length: days }, (_, index) => {
    const day = new Date(since.getTime() + index * 86_400_000);
    const ofDay = rows.filter((row) => row.day.getTime() === day.getTime() && row.totalTokens > 0);
    return {
      day: day.toISOString(),
      tokens: ofDay.reduce((sum, row) => sum + row.totalTokens, 0),
      requests: ofDay.reduce((sum, row) => sum + row.requests, 0),
      providers: ofDay
        .map((row) => ({ provider: row.provider, tokens: row.totalTokens }))
        .sort((a, b) => b.tokens - a.tokens),
      ...dayCost(ofDay, model),
    };
  });
}

/**
 * Uso por provedor e por dia, pra montar o painel de
 * `/admin/configuracoes/modelos-de-ia`. Os serviços cadastrados no painel somam
 * juntos em "custom", que é como `recordUsage` os grava.
 */
export async function getUsageOverview(): Promise<{
  providers: ProviderUsage[];
  daily: DailyUsage[];
  historicalEstimateTokens: number;
}> {
  const today = startOfUtcDay(new Date());
  const since30d = last30Days(today);

  const [last30dRows, historicalEstimateTokens, deepSeekModel] = await Promise.all([
    prisma.aiUsageDaily.findMany({ where: { day: { gte: since30d } } }),
    estimateHistoricalTokens(),
    onlyDeepSeekModel(),
  ]);

  const todayByProvider = new Map(
    last30dRows.filter((r) => r.day.getTime() === today.getTime()).map((r) => [r.provider, r.totalTokens]),
  );
  const last30dByProvider = new Map<string, number>();
  for (const r of last30dRows) {
    last30dByProvider.set(r.provider, (last30dByProvider.get(r.provider) ?? 0) + r.totalTokens);
  }

  const providers: ProviderKey[] = ["gemini", "openai", "grok", "groq", "custom"];
  return {
    daily: dailyUsage(last30dRows, since30d, 30, deepSeekModel),
    providers: providers.map((provider) => {
      const snapshot = rateLimitCache.get(provider);
      const percentUsed =
        provider === "groq" && snapshot
          ? Math.round(((snapshot.limitTokens - snapshot.remainingTokens) / snapshot.limitTokens) * 100)
          : null;
      return {
        provider,
        tokensToday: todayByProvider.get(provider) ?? 0,
        tokensLast30Days: last30dByProvider.get(provider) ?? 0,
        percentUsed,
        noQuotaReason:
          percentUsed !== null ? null : provider === "groq" && !snapshot ? "no_recent_call" : NO_QUOTA_REASON[provider],
      };
    }),
    historicalEstimateTokens,
  };
}
