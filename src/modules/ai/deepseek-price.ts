/**
 * Quanto custa uma chamada na DeepSeek.
 *
 * Preços de https://api-docs.deepseek.com/quick_start/pricing, lidos em
 * 22/12/2026. Mudou lá, mude aqui: o valor é calculado e gravado na hora da
 * chamada, então uma correção não altera os dias já registrados.
 *
 * Fora do horário de pico, em dólares por milhão de tokens, que é o mesmo que
 * milionésimos de dólar por token.
 */
const RATES: Record<string, { cached: number; input: number; output: number }> = {
  "deepseek-flash": { cached: 0.003, input: 0.15, output: 0.6 },
  "deepseek-v4-pro": { cached: 0.022, input: 0.66, output: 1.98 },
};

/** Nomes antigos que a DeepSeek ainda aceita e cobra pelo preço do Flash. */
const ALIASES: Record<string, string> = {
  "deepseek-v4-flash": "deepseek-flash",
  "deepseek-v4-flash-vision-exp": "deepseek-flash",
};

type RawUsage = { prompt_tokens: number; completion_tokens: number; prompt_cache_hit_tokens?: number };

export function isDeepSeekUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    return new URL(url).hostname === "api.deepseek.com";
  } catch {
    return false;
  }
}

function ratesOf(model: string) {
  return RATES[ALIASES[model] ?? model];
}

export function hasDeepSeekPrice(model: string | null): boolean {
  return Boolean(model && ratesOf(model));
}

/** Pico custa o dobro: 1h–4h e 6h–10h UTC, de segunda a sexta. Feriados chineses, sem pico, não entram na conta. */
function isPeak(at: Date): boolean {
  const day = at.getUTCDay();
  const hour = at.getUTCHours();
  return day >= 1 && day <= 5 && ((hour >= 1 && hour < 4) || (hour >= 6 && hour < 10));
}

/** Custo de uma chamada em milionésimos de dólar; indefinido quando o preço não é conhecido. */
export function deepSeekCallCost(baseUrl: string | undefined, model: string, usage: RawUsage, at: Date): number | undefined {
  const rates = ratesOf(model);
  if (!rates || !isDeepSeekUrl(baseUrl)) return undefined;
  const cached = Math.min(usage.prompt_cache_hit_tokens ?? 0, usage.prompt_tokens);
  const cost = cached * rates.cached + (usage.prompt_tokens - cached) * rates.input + usage.completion_tokens * rates.output;
  return Math.round(cost * (isPeak(at) ? 2 : 1));
}

/** Estimativa para tokens gravados sem custo: preço normal e nenhum desconto de cache. */
export function estimateDeepSeekCost(model: string, promptTokens: number, completionTokens: number): number {
  const rates = ratesOf(model);
  return rates ? Math.round(promptTokens * rates.input + completionTokens * rates.output) : 0;
}
