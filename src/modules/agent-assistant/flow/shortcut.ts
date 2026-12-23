/**
 * Clique num atalho da primeira pergunta não depende do modelo: o servidor grava
 * a função na hora. Antes, o modelo às vezes só conversava, nada era gravado e a
 * mesma pergunta voltava.
 */
import { SHORTCUTS } from "@/modules/agent-brief/constants";
import { AGENT_FUNCTIONS } from "@/modules/agent-brief/types";
import type { Actor } from "../types";
import type { FlowDeps } from "./types";

const normalize = (text: string) => text.trim().toLowerCase().replace(/[.!]+$/, "");

/** Devolve um aviso para o modelo quando gravou; `undefined` se a fala não era um atalho. */
export async function recordShortcut(actor: Actor, flow: FlowDeps, text: string): Promise<string | undefined> {
  const next = await flow.brief.nextQuestion(actor.tenantId, actor.agentId);
  if (next?.code !== "B1") return undefined;
  const index = SHORTCUTS.B1.findIndex((label) => normalize(label) === normalize(text));
  const role = AGENT_FUNCTIONS[index];
  // "Outra coisa" precisa de texto: segue com o modelo.
  if (!role || role === "outra") return undefined;
  const saved = await flow.brief.saveAnswer(actor.tenantId, actor.agentId, "B1", role, { origin: "dono", state: "confirmado" });
  return saved.ok ? `JÁ GRAVADO pelo sistema: a resposta do dono (“${text.trim()}”) já está na ficha. Não chame \`responder_pergunta\` para ela nem repita a pergunta anterior: faça a PERGUNTA DA VEZ acima.` : undefined;
}
