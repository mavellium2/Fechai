// Quando o botão Ativar libera. Função pura: a tela mostra o motivo escrito, o servidor repete a conferência.
export type GateInput = {
  /** Itens que faltam, escritos por `activationBlockers`. */
  blockers: readonly string[];
  /** Há número conectado por onde o agente responderia. */
  connected: boolean;
  /** Já existe outro agente ativado: o número conectado pode ser reaproveitado. */
  hasActivated: boolean;
  /** O dono escolheu "Usar o número já conectado". */
  reuse: boolean;
};

export type Gate = { canActivate: boolean; reason: string | null };

/** Frase única com o que falta, para o botão Ativar bloqueado e para a resposta do servidor. */
export function blockersMessage(blockers: readonly string[]): string {
  return `Para ativar, falta: ${blockers.join("; ")}.`;
}

export function activationGate({ blockers, connected, hasActivated, reuse }: GateInput): Gate {
  if (blockers.length) return { canActivate: false, reason: blockersMessage(blockers) };
  if (!connected) return { canActivate: false, reason: "Para ativar, falta conectar o WhatsApp. Se preferir, salve como rascunho e conecte depois." };
  if (hasActivated && !reuse) return { canActivate: false, reason: "Para ativar, escolha usar o número que já está conectado." };
  return { canActivate: true, reason: null };
}
