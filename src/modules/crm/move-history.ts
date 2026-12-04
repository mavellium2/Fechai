/**
 * Movimentações feitas na tela do quadro, para desfazer e refazer. Vive só na
 * memória da página: o histórico de verdade é o `LeadTransition`.
 */
export const CRM_UNDO_LIMIT = 20;

export type CrmMoveDirection = "undo" | "redo";
export type CrmMoveStep<Card> = { card: Card; from: string; to: string };
export type CrmMoveHistory<Card> = {
  done: CrmMoveStep<Card>[]; undone: CrmMoveStep<Card>[];
  /** A última coisa que aconteceu foi um desfazer: é dela que a tela fala. */
  reverted: boolean;
};

export const EMPTY_CRM_HISTORY: CrmMoveHistory<never> = { done: [], undone: [], reverted: false };

/** Movimento novo: entra na pilha de desfazer e encerra o que havia para refazer. */
export function recordCrmMove<Card>(history: CrmMoveHistory<Card>, step: CrmMoveStep<Card>): CrmMoveHistory<Card> {
  return { done: [...history.done, step].slice(-CRM_UNDO_LIMIT), undone: [], reverted: false };
}

/** De onde para onde o lead vai ao desfazer ou refazer o passo. */
export function crmReplayRoute({ from, to }: { from: string; to: string }, direction: CrmMoveDirection) {
  return direction === "undo" ? { from: to, to: from } : { from, to };
}

/**
 * Fecha um desfazer ou refazer que o servidor respondeu. Com `moved`, o passo
 * troca de pilha; sem (o lead já estava lá, ou a tela estava velha), ele sai.
 * Falha de rede ou de sessão não passa por aqui: o passo continua disponível.
 */
export function settleCrmReplay<Card>(
  history: CrmMoveHistory<Card>, step: CrmMoveStep<Card>, direction: CrmMoveDirection, moved: boolean,
): CrmMoveHistory<Card> {
  const [source, target] = direction === "undo" ? ["done", "undone"] as const : ["undone", "done"] as const;
  if (!history[source].includes(step)) return history;
  return {
    ...history,
    [source]: history[source].filter((item) => item !== step),
    [target]: moved ? [...history[target], step] : history[target],
    reverted: moved ? direction === "undo" : history.reverted,
  };
}
