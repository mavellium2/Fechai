/**
 * O que o servidor faz no fim de um turno do fluxo, sem depender do modelo:
 * reconstruir o prompt do agente, mostrar o teste rápido e o fechamento.
 * Falha de qualquer um nunca derruba o turno.
 */
import { logProtectedFailure } from "@/lib/protected-log";
import type { Actor, Capability } from "../types";
import type { ChatEntry, HistoryStore } from "../chat/history";
import { closingMessage } from "./closing";
import type { FlowEffects } from "./effects";
import { quickTest, quickTestHistory, quickTestMessage } from "./quick-test";
import { cleanClientText } from "./words";
import type { FlowDeps, FlowEntry } from "./types";

export type HookCtx = {
  actor: Actor;
  entry: FlowEntry;
  flow: FlowDeps;
  history: HistoryStore;
  /** Mensagens anteriores a este turno. */
  previous: readonly { role: string; content: string }[];
  getCapability: (key: string) => Capability | undefined;
};

const TEST_FAILED = "Não consegui mostrar o teste agora. Você pode testar pelo chat de teste do painel e seguimos daqui.";

/** `buildAgentPrompt`: o prompt do agente acompanha as respostas. Falha não derruba o turno. */
export async function safeRebuild(actor: Actor, flow: FlowDeps): Promise<void> {
  try {
    await flow.rebuildPrompt(actor.tenantId, actor.agentId);
  } catch {
    logProtectedFailure("[assistente] reconstrução do prompt falhou");
  }
}

async function quickTestEntry(ctx: HookCtx, mode: NonNullable<FlowEffects["quickTest"]>): Promise<ChatEntry> {
  const { shown, lastSituation } = quickTestHistory(ctx.previous);
  const opts = mode === "outra" ? { variant: shown } : mode === "mesma" ? { situation: lastSituation ?? undefined } : {};
  const result = await quickTest(ctx.actor, ctx.flow, opts).catch(() => null);
  const text = result?.ok ? quickTestMessage(result) : TEST_FAILED;
  return ctx.history.save(ctx.actor, "assistant", cleanClientText(text));
}

/** Mensagens extras do fim do turno, na ordem: teste rápido, depois fechamento. */
export async function finishFlow(effects: FlowEffects, ctx: HookCtx): Promise<ChatEntry[]> {
  const extra: ChatEntry[] = [];
  // O prompt é reconstruído antes do teste, para o teste mostrar o agente já com as respostas.
  if (effects.rebuild) await safeRebuild(ctx.actor, ctx.flow);
  if (effects.quickTest) extra.push(await quickTestEntry(ctx, effects.quickTest));
  if (effects.done) {
    try {
      const text = await closingMessage(ctx.actor, ctx.entry, ctx.flow, ctx.getCapability);
      extra.push(await ctx.history.save(ctx.actor, "assistant", cleanClientText(text)));
    } catch {
      logProtectedFailure("[assistente] fechamento falhou");
    }
  }
  return extra;
}
