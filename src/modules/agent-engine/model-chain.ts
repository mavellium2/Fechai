import {
  AiError,
  createProvider,
  getCooldownMinutes,
  isAiError,
  markCredentialCooldown,
  markCredentialOk,
  resolveSecret,
  type ChainStep,
  type LLMProvider,
  type LlmMessage,
  type LlmResult,
  type LlmToolSchema,
} from "@/modules/ai";
import { recordUsage } from "@/modules/ai/usage";

/**
 * Chama `complete` no provider atual; se falhar com `AiError`, tenta os
 * modelos da chain de fallback em ordem (ex.: Gemini → Grok → Groq). Devolve
 * o provider que respondeu junto do resultado, para o turno seguir com ele.
 * Se todos falharem, propaga o último erro. O gasto entra na conta de `tenantId`.
 */
export async function completeWithFallback(
  messages: LlmMessage[],
  toolSchemas: LlmToolSchema[],
  chain: ChainStep[],
  attempted: Set<string>,
  tenantId: string,
): Promise<{ llm: LLMProvider; result: LlmResult }> {
  let lastErr: AiError | null = null;

  for (const step of chain) {
    // Um degrau é "modelo + credencial": duas chaves do mesmo modelo são dois
    // degraus distintos, e é isso que permite esgotar a primeira e seguir
    // para a segunda.
    const stepKey = `${step.model.id}:${step.credentialId ?? "env"}`;
    if (attempted.has(stepKey)) continue;

    const apiKey = await resolveSecret(step.model.provider, step.credentialId);
    const provider = createProvider(step.model, apiKey);

    // Degrau sem chave nenhuma (credencial some do banco e o ambiente também
    // não tem) não vira erro de rede: é só pular para o próximo. Se nenhum
    // sobrar, quem decide o que dizer ao lead é o `throw` lá embaixo.
    if (typeof provider.isConfigured === "function" && !provider.isConfigured()) {
      attempted.add(stepKey);
      console.warn("[orchestrator] Fallback sem credencial configurada", step.model.provider, step.model.id);
      continue;
    }

    try {
      const result = await provider.complete(messages, toolSchemas);
      // Registrado no provider que RESPONDEU — é o que dá atribuição de uso
      // confiável, e o que o painel usa para dizer quem está atendendo.
      recordUsage(provider.provider, result.usage, tenantId).catch(() => {});
      if (step.credentialId) markCredentialOk(step.credentialId).catch(() => {});
      return { llm: provider, result };
    } catch (err) {
      if (!isAiError(err)) throw err;
      const { code } = err;
      lastErr = err;
      // Só quem FALHOU sai do turno. O Set vive o turno inteiro (uma chamada
      // por rodada de ferramenta): marcar também quem respondeu fazia a rodada
      // seguinte pular o modelo que estava funcionando e descer a cadeia até
      // esgotá-la — o lead recebia "Tive um problema para responder" no meio
      // de um agendamento (consultar livres → marcar → responder).
      attempted.add(stepKey);

      // Cota estourada põe a credencial de molho: sem isso, cada turno
      // seguinte gastaria a latência do mesmo erro antes de cair para a
      // próxima chave. Só para falha de cota/limite — chave inválida não
      // melhora com o tempo, e o admin precisa ver o erro para corrigir.
      if (step.credentialId && (code === "quota_exceeded" || code === "rate_limit")) {
        const minutes = await getCooldownMinutes().catch(() => 5);
        markCredentialCooldown(step.credentialId, minutes, code).catch(() => {});
      }

      console.warn("[orchestrator] Fallback indisponível", step.model.provider, step.model.id, code);
    }
  }

  // Cadeia vazia ou toda sem credencial é problema de CONFIGURAÇÃO, não bug:
  // vai como `AiError` de `auth` para o `catch` do turno tratar como qualquer
  // outra indisponibilidade — o lead recebe a mensagem de sempre, a conversa
  // sobe para humano e o console registra a causa. Um `Error` cru aqui subia
  // até o render da página e quebrava a tela inteira de /conversas.
  throw (
    lastErr ??
    new AiError("auth", "Nenhum provedor de IA disponível na cadeia.", {
      provider: chain[0]?.model.provider ?? "openai",
      model: chain[0]?.model.id ?? "-",
    })
  );
}
