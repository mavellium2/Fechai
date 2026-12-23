/**
 * Fechamento da conversa (roteiro de entrada, "Fechamento"): as três listas
 * saem da configuração real (`agentBriefService.closing`), nunca do texto da
 * conversa. A ativação é o botão da tela; aqui só se pergunta.
 */
import type { Actor, Capability } from "../types";
import { AUTOMATIC_CAPABILITY, type AutomaticKind } from "./automatic";
import { painOf } from "./greeting";
import type { AgentFunction, FlowDeps, FlowEntry } from "./types";

export const CLOSING_TITLE = "Pronto. Veja como ele ficou:";

const bullets = (items: readonly string[], empty: string) => (items.length ? items.map((i) => `- ${i}`).join("\n") : `- ${empty}`);

/** A mensagem automática que resolve a dor de cada função sugerida. */
const MAIN_TASK: Partial<Record<AgentFunction, AutomaticKind>> = { confirmar_horarios: "lembrete", retomar: "retomada" };

/**
 * No primeiro agente, "Agora não" na tarefa da dor principal precisa aparecer
 * no fechamento. Não há campo novo: o aviso sai do estado real da função (se a
 * mensagem não está ligada, a tarefa está desligada), seja por "Agora não", seja por cartão sem resposta.
 */
export async function painTaskWarning(
  actor: Actor,
  entry: FlowEntry,
  deps: FlowDeps,
  getCapability: (key: string) => Capability | undefined,
): Promise<string | null> {
  if (entry !== "primeiro") return null;
  const profile = await deps.profile(actor.tenantId);
  const pain = painOf(profile.values);
  const role = pain ? deps.suggestFunctionByPain(pain, profile.niche) : null;
  const kind = role ? MAIN_TASK[role] : undefined;
  const capability = kind ? getCapability(AUTOMATIC_CAPABILITY[kind]) : undefined;
  if (!pain || !capability) return null;
  const state = (await capability.read(actor.tenantId, actor.agentId).catch(() => null)) as { enabled?: unknown } | null;
  return state && state.enabled !== true ? `A tarefa que resolve ${pain} está desligada.` : null;
}

export async function closingMessage(
  actor: Actor,
  entry: FlowEntry,
  deps: FlowDeps,
  getCapability: (key: string) => Capability | undefined,
): Promise<string> {
  const [closing, blockers, warning] = await Promise.all([
    deps.brief.closing(actor.tenantId, actor.agentId),
    deps.brief.activationBlockers(actor.tenantId, actor.agentId),
    painTaskWarning(actor, entry, deps, getCapability).catch(() => null),
  ]);
  const missing = [...closing.missing.map((m) => m.label), ...(warning ? [warning] : [])];
  const ask = blockers.length
    ? `Ainda não dá para ativar: ${blockers.join("; ")}.`
    : "Quer ativar agora? O botão Ativar está na tela.";
  return [
    CLOSING_TITLE,
    `Ele já faz:\n${bullets(closing.does, "ainda nada")}`,
    `Ele não faz:\n${bullets(closing.doesNot, "nada de especial")}`,
    `Falta configurar:\n${bullets(missing, "nada")}`,
    ask,
  ].join("\n\n");
}
