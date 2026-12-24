/**
 * Um turno do chat do assistente: grava a fala do cliente, chama o modelo,
 * executa `consultar`/`propor`/`registrar_pedido` e grava a resposta. O modelo
 * nunca altera o agente; só o botão Aplicar (Server Action) faz isso.
 */
import { logProtectedFailure } from "@/lib/protected-log";
import { hasToolMarkup } from "@/modules/agent-engine/tool-markup";
import type { LlmMessage, LlmResult, LlmToolSchema } from "@/modules/ai";
import type { Actor, AssistantService, Capability, ChangeView } from "../types";
import { DAILY_MESSAGE_LIMIT, type ChatEntry, type HistoryStore } from "./history";
import type { AssistantMode } from "./first-agent";
import { catalogEntry, systemPrompt } from "./prompt";
import { UNMET_REPLY, assistantTools, runAssistantTool } from "./tools";
import { mergeEffects, type FlowEffects } from "../flow/effects";
import { flowSection } from "../flow/prompt";
import { loadFlowSnapshot } from "../flow/snapshot";
import { quickTestHistory } from "../flow/quick-test";
import { recordShortcut } from "../flow/shortcut";
import { finishFlow } from "../flow/turn-hooks";
import type { FlowToolCtx } from "../flow/tools";
import type { FlowDeps, FlowEntry } from "../flow/types";
import { cleanClientText, looksLikeRuleBypass } from "../flow/words";

export const MAX_TEXT = 1500;
const MAX_ROUNDS = 5;
const CONTEXT = 20;

export const AI_DOWN = "Não consegui responder agora. Tente de novo em instantes ou ajuste pela tela ao lado.";
export const LIMIT_REACHED = "Você chegou ao limite de mensagens de hoje neste agente. Volte amanhã ou ajuste pela tela ao lado.";
const FALLBACK = "Não entendi bem. Pode dizer de outro jeito?";
export const BYPASS_REPLY = "Só posso ajudar a configurar este agente. Nada foi alterado.";

export type TurnDeps = {
  service: AssistantService;
  listCapabilities: () => Capability[];
  getCapability: (key: string) => Capability | undefined;
  complete: (messages: LlmMessage[], tools: LlmToolSchema[], tenantId: string) => Promise<LlmResult>;
  history: HistoryStore;
  agentName: string;
  /** Ficha do agente, construtora do prompt, Perfil e teste (modo `agent_flow`); sem isto, usa a ligação real. */
  flow?: FlowDeps;
  /** Alternativa a `input.mode`, para quem monta as dependências uma vez. */
  mode?: AssistantMode;
};

export type TurnInput = { mode?: AssistantMode; entry?: FlowEntry; /** Com arquivo anexado a mensagem pode ser maior. */ maxText?: number };

export type TurnResult =
  | { ok: true; messages: ChatEntry[]; change: ChangeView | null }
  | { ok: false; error: string };

/** `first_agent` é o apelido de `agent_flow` com `entry: "primeiro"`. */
function flowEntryOf(mode: AssistantMode | undefined, entry: FlowEntry | undefined): FlowEntry | null {
  if (mode === "first_agent") return "primeiro";
  return mode === "agent_flow" ? (entry ?? "primeiro") : null;
}

type FlowRun = { entry: FlowEntry; flow: FlowDeps; quickTestShown: boolean; /** Aviso ao modelo sobre o que o servidor já gravou neste turno. */ note?: string };

async function buildSystem(actor: Actor, capabilities: Capability[], deps: TurnDeps, run: FlowRun | null): Promise<string> {
  const entries = await Promise.all(capabilities.map((c) => catalogEntry(c, actor.tenantId, actor.agentId)));
  // Ficha ou Perfil que falham não derrubam o turno: o assistente segue sem o roteiro.
  const section = run ? await loadFlowSection(actor, deps, run).catch(() => undefined) : undefined;
  return systemPrompt({ agentName: deps.agentName, entries, ...(section ? { flowSection: section } : {}) });
}

async function loadFlowSection(actor: Actor, deps: TurnDeps, run: FlowRun): Promise<string> {
  const snapshot = await loadFlowSnapshot({ actor, entry: run.entry, deps: run.flow, service: deps.service, quickTestShown: run.quickTestShown });
  return run.note ? `${flowSection(snapshot)}\n${run.note}` : flowSection(snapshot);
}

type RoundsOutcome = { change: ChangeView | null; unmet: boolean; reply: string; effects: FlowEffects };
type Rounds = { actor: Actor; deps: TurnDeps; system: string; history: LlmMessage[]; text: string; tools: ReturnType<typeof assistantTools>; flowCtx?: FlowToolCtx };

/** Conversa com o modelo por até `MAX_ROUNDS` voltas, executando as funções pedidas. */
async function talkToModel({ actor, deps, system, history, text, tools, flowCtx }: Rounds, out: RoundsOutcome): Promise<void> {
  const exchanged: LlmMessage[] = [];
  for (let round = 0; round < MAX_ROUNDS; round++) {
    // Na última rodada o modelo fica sem funções, para não terminar sem resposta.
    const result = await deps.complete(
      [{ role: "system", content: system }, ...history, { role: "user", content: text }, ...exchanged],
      round === MAX_ROUNDS - 1 ? [] : tools,
      actor.tenantId,
    );
    if (!result.toolCalls.length) {
      out.reply = result.content.trim();
      return;
    }
    exchanged.push({ role: "assistant", content: result.content, toolCalls: result.toolCalls });
    for (const call of result.toolCalls) {
      // Uma proposta por turno: o cartão é um só e o cliente decide uma coisa de cada vez.
      const done = call.name === "propor" && out.change
        ? { result: { ok: false, erro: "Já há uma proposta neste turno. Termine com ela e ofereça a próxima depois." } }
        : await runAssistantTool(actor, call, deps, flowCtx);
      if ("proposal" in done && done.proposal) out.change = done.proposal;
      if ("unmet" in done && done.unmet) out.unmet = true;
      if ("effects" in done) mergeEffects(out.effects, done.effects);
      exchanged.push({ role: "tool", toolCallId: call.id, content: JSON.stringify(done.result) });
    }
  }
}

async function prepareFlow(mode: AssistantMode | undefined, entry: FlowEntry | undefined, deps: TurnDeps, previous: readonly ChatEntry[]): Promise<FlowRun | null> {
  const flowEntry = flowEntryOf(mode, entry);
  if (!flowEntry) return null;
  const flow = deps.flow ?? (await import("../flow/deps")).flowDeps;
  return { entry: flowEntry, flow, quickTestShown: quickTestHistory(previous).shown > 0 };
}

const emptyOutcome = (): RoundsOutcome => ({ change: null, unmet: false, reply: "", effects: {} });

export async function runAssistantTurn(actor: Actor, rawText: string, deps: TurnDeps, input: TurnInput = {}): Promise<TurnResult> {
  const text = rawText.trim();
  if (!text) return { ok: false, error: "Escreva o que você quer ajustar." };
  const limit = input.maxText ?? MAX_TEXT;
  if (text.length > limit) return { ok: false, error: `Use até ${MAX_TEXT} caracteres por mensagem.` };
  if ((await deps.history.countUserMessagesToday(actor)) >= DAILY_MESSAGE_LIMIT) return { ok: false, error: LIMIT_REACHED };

  const previous = await deps.history.load(actor, CONTEXT);
  const userMessage = await deps.history.save(actor, "user", text);
  const saved: ChatEntry[] = [userMessage];
  const run = await prepareFlow(input.mode ?? deps.mode, input.entry, deps, previous).catch(() => null);
  if (run) run.note = await recordShortcut(actor, run.flow, text).catch(() => undefined);

  const finish = async (content: string, change: ChangeView | null, effects: FlowEffects = {}): Promise<TurnResult> => {
    saved.push(...(effects.messages ?? []));
    saved.push(await deps.history.save(actor, "assistant", run ? cleanClientText(content) : content, change?.id));
    if (run) {
      const ctx = { actor, entry: run.entry, flow: run.flow, history: deps.history, previous, getCapability: deps.getCapability };
      saved.push(...(await finishFlow(effects, ctx)));
    }
    return { ok: true, messages: saved, change };
  };

  // Pedido para ignorar as regras nunca vira ordem: nada muda, o modelo nem é chamado, e fica um alerta sem o texto.
  if (looksLikeRuleBypass(text)) {
    logProtectedFailure("[assistente] pedido para ignorar as regras");
    return finish(BYPASS_REPLY, null);
  }

  const capabilities = deps.listCapabilities();
  const outcome = emptyOutcome();
  try {
    const system = await buildSystem(actor, capabilities, deps, run);
    const history: LlmMessage[] = previous.map((m) => ({ role: m.role, content: m.content }));
    const flowCtx = run ? { flow: run.flow, history: deps.history, service: deps.service, text, quickTestShown: run.quickTestShown } : undefined;
    const tools = assistantTools(capabilities.map((c) => c.key), Boolean(run));
    await talkToModel({ actor, deps, system, history, text, tools, flowCtx }, outcome);
  } catch {
    logProtectedFailure("[assistente] turno falhou");
    return finish(AI_DOWN, outcome.change, outcome.effects);
  }
  const { change, unmet, effects } = outcome;
  let { reply } = outcome;

  // Pedido fora do catálogo: a resposta é a do sistema, sem prazo nem promessa.
  if (unmet && !change) return finish(UNMET_REPLY, null, effects);
  if (!reply || hasToolMarkup(reply)) reply = change ? `Preparei a mudança: ${change.summary}.` : FALLBACK;
  return finish(reply, change, effects);
}
