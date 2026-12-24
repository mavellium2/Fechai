import type { z } from "zod";
import { AiError, createProvider, getUsableChain, isAiError, resolveSecret, type LlmMessage } from "@/modules/ai";
import { recordUsage } from "@/modules/ai/usage";

/**
 * Chamada de IA das construtora e revisora: mesma cadeia de modelos do
 * atendimento, resposta em JSON (sem ferramentas), validada com Zod.
 * Nunca lança. `unavailable` = sem IA utilizável; `invalid` = resposta fora do contrato.
 * O gasto entra na conta de `tenantId`.
 */
export type JsonCall<T> = { ok: true; data: T } | { ok: false; reason: "unavailable" | "invalid" };

const TIMEOUT_MS = 60_000;

async function complete(messages: LlmMessage[], tenantId: string): Promise<string> {
  const chain = await getUsableChain();
  let lastError: unknown = null;
  for (const step of chain) {
    const provider = createProvider(step.model, await resolveSecret(step.model.provider, step.credentialId));
    if (!provider.isConfigured()) continue;
    try {
      const result = await provider.complete(messages, [], { signal: AbortSignal.timeout(TIMEOUT_MS) });
      recordUsage(provider.provider, result.usage, tenantId).catch(() => {});
      return result.content;
    } catch (error) {
      if (!isAiError(error)) throw error;
      lastError = error;
    }
  }
  throw lastError ?? new AiError("auth", "Nenhum provedor de IA disponível.", { provider: chain[0]?.model.provider ?? "openai", model: chain[0]?.model.id ?? "-" });
}

/** Pega o primeiro objeto JSON do texto (a IA às vezes cerca a resposta com ```json). */
export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

export async function callJson<T>(system: string, user: string, schema: z.ZodType<T>, tenantId: string): Promise<JsonCall<T>> {
  let content: string;
  try {
    content = await complete([{ role: "system", content: system }, { role: "user", content: user }], tenantId);
  } catch {
    return { ok: false, reason: "unavailable" };
  }
  const parsed = schema.safeParse(extractJson(content));
  return parsed.success ? { ok: true, data: parsed.data } : { ok: false, reason: "invalid" };
}
