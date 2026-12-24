import {
  AiError,
  createProvider,
  getUsableChain,
  isAiError,
  resolveSecret,
  type LlmMessage,
  type LlmResult,
  type LlmToolSchema,
} from "@/modules/ai";
import { recordUsage } from "@/modules/ai/usage";

/**
 * Mesma cadeia de modelos do atendimento (/admin/configuracoes/modelos-de-ia), sem pôr credencial em
 * quarentena: configuração de conta não pode deixar o atendimento sem chave.
 * O gasto entra na conta de `tenantId`.
 */
export async function completeOnboarding(messages: LlmMessage[], tools: LlmToolSchema[], tenantId: string): Promise<LlmResult> {
  try {
    return await tryChain(messages, tools, tenantId);
  } catch (error) {
    // Pico de demanda do provedor costuma passar em segundos. Cota e credencial não.
    if (!isAiError(error) || error.code !== "provider") throw error;
    await new Promise((resolve) => setTimeout(resolve, 2000));
    return tryChain(messages, tools, tenantId);
  }
}

async function tryChain(messages: LlmMessage[], tools: LlmToolSchema[], tenantId: string): Promise<LlmResult> {
  const chain = await getUsableChain();
  let lastError: unknown = null;

  for (const step of chain) {
    const provider = createProvider(step.model, await resolveSecret(step.model.provider, step.credentialId));
    if (!provider.isConfigured()) continue;
    try {
      const result = await provider.complete(messages, tools, { signal: AbortSignal.timeout(45_000) });
      recordUsage(provider.provider, result.usage, tenantId).catch(() => {});
      return result;
    } catch (error) {
      if (!isAiError(error)) throw error;
      lastError = error;
    }
  }

  throw (
    lastError ??
    new AiError("auth", "Nenhum provedor de IA disponível para o onboarding.", {
      provider: chain[0]?.model.provider ?? "openai",
      model: chain[0]?.model.id ?? "-",
    })
  );
}
