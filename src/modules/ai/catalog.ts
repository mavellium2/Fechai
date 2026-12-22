import type { ProviderKey } from "./types";

/**
 * Catálogo de modelos oferecidos no painel admin.
 *
 * Os números de limite/preço são REFERÊNCIA para a decisão de quem troca o
 * modelo — não são consultados em runtime. Google revisa o free tier sem aviso
 * (cortou 50-80% em dez/2025), então trate como estimativa e confira em
 * https://ai.google.dev/gemini-api/docs/rate-limits antes de prometer volume.
 * Última conferência: 2026-07-24 (ver docs/pesquisa-llm-2026-07.md).
 */
export type AiModelInfo = {
  id: string;
  provider: ProviderKey;
  label: string;
  tier: "free" | "paid";
  /** Para que serve / quando escolher. */
  description: string;
  /** Limites relevantes (free tier) ou throughput (pago). */
  limits: string;
  /** Custo por 1M tokens entrada/saída. */
  pricing: string;
  /** Exige chave do provedor nesta env var. Vazio nos provedores cadastrados
   *  pelo admin, cuja chave vem sempre do banco. */
  envKey: "GEMINI_API_KEY" | "OPENAI_API_KEY" | "XAI_API_KEY" | "GROQ_API_KEY" | "";
  /**
   * URL base da API — presente só nos provedores cadastrados pelo admin
   * (`provider: "custom"`). Os embutidos têm a URL no próprio adapter.
   */
  baseUrl?: string;
};

export const AI_MODELS: AiModelInfo[] = [
  {
    id: "gemini-2.5-flash",
    provider: "gemini",
    label: "Gemini 2.5 Flash",
    tier: "free",
    description: "Modelo mais rápido e versátil. Padrão recomendado.",
    limits: "Sem limite específico no plano gratuito",
    pricing: "Grátis no plano gratuito",
    envKey: "GEMINI_API_KEY",
  },
  {
    id: "gemini-2.0-flash-lite",
    provider: "gemini",
    label: "Gemini 2.0 Flash Lite",
    tier: "free",
    description: "Versão mais leve, ideal para processos em cadeia.",
    limits: "Sem limite específico no plano gratuito",
    pricing: "Grátis no plano gratuito",
    envKey: "GEMINI_API_KEY",
  },
  {
    id: "gemini-2.5-pro",
    provider: "gemini",
    label: "Gemini 2.5 Pro",
    tier: "free",
    description: "Melhor raciocínio e análise. Use quando precisar de mais qualidade.",
    limits: "Sem limite específico no plano gratuito",
    pricing: "Grátis no plano gratuito",
    envKey: "GEMINI_API_KEY",
  },
  {
    id: "gemini-3.5-flash",
    provider: "gemini",
    label: "Gemini 3.5 Flash",
    tier: "free",
    description: "Modelo mais recente com melhorias de qualidade e velocidade.",
    limits: "Sem limite específico no plano gratuito",
    pricing: "Grátis no plano gratuito",
    envKey: "GEMINI_API_KEY",
  },
  {
    id: "gemini-3.6-flash",
    provider: "gemini",
    label: "Gemini 3.6 Flash",
    tier: "paid",
    description: "Geração atual paga do Flash. Exige cobrança ativa no Google AI Studio.",
    limits: "Sem cota diária. O ritmo de uso depende do plano",
    pricing: "US$ 1,50 / US$ 7,50",
    envKey: "GEMINI_API_KEY",
  },
  {
    id: "gpt-4o-mini",
    provider: "openai",
    label: "GPT-4o mini",
    tier: "paid",
    description: "Opção econômica da OpenAI. Precisa de chave com crédito.",
    limits: "Conforme o plano da conta OpenAI",
    pricing: "US$ 0,15 / US$ 0,60",
    envKey: "OPENAI_API_KEY",
  },
  {
    id: "grok-4.3",
    provider: "grok",
    label: "Grok 4.3",
    tier: "paid",
    description:
      "Assume sozinho quando o Gemini do plano gratuito falha ou fica sem cota. Precisa de chave com crédito.",
    limits: "Conforme o plano da conta xAI",
    pricing: "US$ 0,75 / US$ 2,50",
    envKey: "XAI_API_KEY",
  },
  {
    id: "openai/gpt-oss-120b",
    provider: "groq",
    label: "GPT-OSS 120B",
    tier: "paid",
    // Substituiu o llama-3.3-70b-versatile, descontinuado pela Groq em 2026-08-16.
    description: "Terceira opção automática, depois do Gemini e do Grok. Precisa de chave do Groq.",
    limits: "Conforme o plano da conta Groq",
    pricing: "US$ 0,15 / US$ 0,60",
    envKey: "GROQ_API_KEY",
  },
];

/** Modelo usado quando não há nada salvo no banco. */
export const DEFAULT_MODEL_ID = "gemini-2.5-flash";

/** Modelo xAI usado como 2º fallback quando um Gemini do free tier falha. */
export const GROK_FALLBACK_MODEL_ID = "grok-4.3";

/** Modelo Groq usado como 3º fallback quando Grok também falha. */
export const GROQ_FALLBACK_MODEL_ID = "openai/gpt-oss-120b";

/**
 * Chain de fallback de um Gemini do free tier: Grok → Groq.
 * Só entram na lista os que têm chave configurada neste ambiente. Vazio = o
 * agente não tem fallback cross-provider (ex.: Gemini pago como modelo ativo).
 */
export function getGeminiFallbackChain(modelId: string): string[] {
  const model = findModel(modelId);
  if (!model || model.provider !== "gemini" || model.tier !== "free") return [];
  return [GROK_FALLBACK_MODEL_ID, GROQ_FALLBACK_MODEL_ID].filter((id) => {
    const fb = findModel(id);
    return Boolean(fb && process.env[fb.envKey]);
  });
}

export function findModel(id: string): AiModelInfo | undefined {
  return AI_MODELS.find((m) => m.id === id);
}
