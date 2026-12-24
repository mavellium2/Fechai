import type { ChainStep, LLMProvider, LlmMessage, LlmToolSchema } from "@/modules/ai";
import { completeWithFallback } from "./model-chain";
import { hasToolMarkup } from "./tool-markup";
import { runToolHandler, type ToolContext } from "./tools";

const MAX_TOOL_ITERATIONS = 3;

/** O que já aconteceu no turno. Fica fora do ciclo porque o tratamento de erro também precisa saber. */
export type LoopState = {
  toolsUsed: string[];
  /** Um comando veio escrito como texto e a resposta foi refeita. Só acontece uma vez por turno. */
  retried: boolean;
  /** O comando perdido era de agenda: só vale resposta com horário provado. */
  recoveringSchedule: boolean;
  llm: LLMProvider | null;
};
export const newLoopState = (): LoopState => ({ toolsUsed: [], retried: false, recoveringSchedule: false, llm: null });

export type LoopOutcome =
  | { kind: "reply"; content: string }
  /** Não dá para confiar na resposta: a equipe assume. */
  | { kind: "hand_over" };
const HAND_OVER: LoopOutcome = { kind: "hand_over" };
const reply = (content: string): LoopOutcome => ({ kind: "reply", content });

/** Conversa com o modelo e executa as ferramentas até sair um texto. */
export async function runToolLoop(
  input: { systemPrompt: string; messages: LlmMessage[]; toolSchemas: LlmToolSchema[]; chain: ChainStep[]; ctx: ToolContext },
  state: LoopState,
): Promise<LoopOutcome> {
  const { systemPrompt, messages, toolSchemas, chain, ctx } = input;
  const attempted = new Set<string>();
  for (let i = 0; i < MAX_TOOL_ITERATIONS; i++) {
    // Chama o LLM e, se falhar, caminha pela chain de fallback (ex.: Gemini
    // → Grok → Groq). `attempted` evita repetir quem já deu erro.
    const completion = await completeWithFallback(
      messages,
      toolSchemas,
      chain,
      attempted,
      ctx.tenantId,
    );
    state.llm = completion.llm;
    let result = completion.result;

    if (hasToolMarkup(result.content)) {
      if (state.retried) return HAND_OVER;
      state.retried = true;
      state.recoveringSchedule = /list_available_slots|reschedule_meeting|list_appointments|schedule_meeting/i.test(result.content);
      // Depois de uma ação, só regenere o texto para não duplicar efeitos.
      const retryTools = state.toolsUsed.some(name => !["list_available_slots", "list_appointments"].includes(name)) ? [] : toolSchemas;
      const retry = await completeWithFallback([
        { role: "system", content: systemPrompt + "\nUse apenas ferramentas estruturadas habilitadas. Nunca escreva comandos na resposta. Confira o ano solicitado e só confirme alterações comprovadas pela agenda." },
        ...messages.slice(1),
      ], retryTools, chain, attempted, ctx.tenantId);
      state.llm = retry.llm;
      result = retry.result;
      if (hasToolMarkup(result.content) || (!retryTools.length && result.toolCalls.length)) return HAND_OVER;
    }

    if (result.toolCalls.length === 0) {
      return reply(result.content);
    }

    messages.push({ role: "assistant", content: result.content, toolCalls: result.toolCalls });
    for (const call of result.toolCalls) {
      if (state.recoveringSchedule && !["list_available_slots", "list_appointments", "reschedule_meeting"].includes(call.name)) {
        return HAND_OVER;
      }
      if (!toolSchemas.some((tool) => tool.name === call.name)) {
        messages.push({ role: "tool", toolCallId: call.id, content: "Ação não habilitada para este agente." });
        continue;
      }
      state.toolsUsed.push(call.name);
      const out = await runToolHandler(call.name, ctx, call.arguments);
      messages.push({ role: "tool", toolCallId: call.id, content: out });
      if (ctx.replyOverride || (state.recoveringSchedule && ctx.rescheduleConfirmed)) break;
    }

    if (state.recoveringSchedule && ctx.rescheduleConfirmed) {
      return reply(`Seu horário está confirmado para ${ctx.rescheduleConfirmed}.`);
    }
    if (ctx.replyOverride) {
      return reply(ctx.replyOverride);
    }

    if (i === MAX_TOOL_ITERATIONS - 1) {
      // Última iteração: força uma resposta em texto sem mais tools. Passa
      // pela cadeia como as outras chamadas: um soluço do provedor aqui, com
      // as ferramentas já executadas, não pode virar mensagem de erro.
      const closing = await completeWithFallback(messages, [], chain, attempted, ctx.tenantId);
      state.llm = closing.llm;
      return reply(closing.result.content);
    }
  }
  return reply("");
}
