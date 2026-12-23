/**
 * Saudação das três entradas do Fluxo B (roteiro de entrada, "Três jeitos de
 * entrar"). Texto fixo, sem modelo. Só a saudação muda; perguntas e regras são as mesmas.
 */
import type { Actor } from "../types";
import type { ChatEntry, HistoryStore } from "../chat/history";
import { cleanClientText, shortcutLines } from "./words";
import { FUNCTION_NAME, FUNCTION_VERB, type AgentFunction, type FlowDeps, type FlowEntry } from "./types";

/** Chaves do Perfil onde a dor principal pode estar (a Fase 2 define o campo; ver README). */
const PAIN_KEYS = ["mainPain", "pain", "painPoint", "goals"] as const;

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const lowerFirst = (text: string) => (text ? text[0]!.toLowerCase() + text.slice(1) : text);

/** Dor principal em texto, lida do Perfil (ou da ficha atual). */
export function painOf(values: Record<string, unknown>): string | null {
  for (const key of PAIN_KEYS) {
    const raw = values[key];
    const text = Array.isArray(raw) ? String(raw[0] ?? "") : typeof raw === "string" ? raw : "";
    if (oneLine(text)) return lowerFirst(oneLine(text)).slice(0, 120);
  }
  return null;
}

export function primeiroText(pain: string, role: AgentFunction): string {
  return `Vamos criar seu primeiro agente. Como o que mais incomoda é ${pain}, sugiro um que ${FUNCTION_VERB[role]}. Começamos por ele?\n${shortcutLines(["Sim, começar por ele", "Prefiro outra coisa"])}`;
}

export function novoText(others: { name: string; role: AgentFunction | null }[]): string {
  if (!others.length) return "Vamos criar um agente. O que ele vai fazer?";
  const list = others.map((o) => (o.role ? `${o.name}, que ${FUNCTION_VERB[o.role]}` : o.name));
  const joined = list.length > 1 ? `${list.slice(0, -1).join(", ")} e ${list.at(-1)}` : list[0]!;
  return `Vamos criar mais um agente. Você já tem ${joined}. O que este vai fazer?`;
}

export function copiaText(name: string): string {
  return `Vou partir do ${name}. O que este vai ter de diferente?`;
}

export const functionName = (role: AgentFunction) => FUNCTION_NAME[role];

async function greetingFor(actor: Actor, entry: FlowEntry, copyFromAgentId: string | undefined, deps: FlowDeps): Promise<string> {
  if (entry === "copia" && copyFromAgentId) {
    const name = await deps.agentName(actor.tenantId, copyFromAgentId);
    if (name) {
      await deps.copyBriefFrom(actor.tenantId, copyFromAgentId, actor.agentId);
      return copiaText(name);
    }
  }
  if (entry === "novo" || entry === "copia") return novoText(await deps.otherAgents(actor.tenantId, actor.agentId));
  return primeiroGreeting(actor, deps);
}

async function primeiroGreeting(actor: Actor, deps: FlowDeps): Promise<string> {
  const profile = await deps.profile(actor.tenantId);
  const pain = painOf(profile.values);
  const role = pain ? deps.suggestFunctionByPain(pain, profile.niche) : null;
  if (pain && role) return primeiroText(pain, role);
  // Sem dor conhecida: a primeira pergunta do roteiro (B1), direto.
  const question = await deps.brief.nextQuestion(actor.tenantId, actor.agentId);
  return question ? `Vamos criar seu primeiro agente. ${question.text}\n${shortcutLines(question.shortcuts)}` : "Vamos criar seu primeiro agente. O que ele vai fazer?";
}

export type GreetingStore = { history: HistoryStore; flow: FlowDeps };

/**
 * Primeira mensagem do assistente no fluxo. Idempotente: só grava se o histórico
 * do agente está vazio, e só então copia a ficha (duas abas ao mesmo tempo
 * podem, no limite, gravar duas).
 */
export async function ensureFlowGreeting(
  actor: Actor,
  entry: FlowEntry,
  copyFromAgentId?: string,
  deps?: Partial<GreetingStore>,
): Promise<ChatEntry | null> {
  const history = deps?.history ?? (await import("../chat/history")).prismaHistory;
  if ((await history.load(actor, 1)).length > 0) return null;
  const flow = deps?.flow ?? (await import("./deps")).flowDeps;
  const text = await greetingFor(actor, entry, copyFromAgentId, flow);
  return history.save(actor, "assistant", cleanClientText(text));
}
