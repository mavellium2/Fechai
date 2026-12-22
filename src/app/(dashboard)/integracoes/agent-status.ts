/** Textos puros do estado do agente e das regras de atendimento (sem React). */

export function agentStatusLabel(enabled: boolean): string {
  return enabled ? "Agente respondendo" : "Agente pausado";
}

/** Onde a regra vale: com as duas conexões, em todos os números da conta. */
export function ruleScope(allNumbers: boolean): string {
  return allNumbers ? "em todos os números conectados" : "neste número";
}

export function agentStatusTitle(agentName: string, enabled: boolean): string {
  return enabled ? `${agentName} está respondendo` : `${agentName} está em silêncio`;
}

export function agentStatusEffect(enabled: boolean, allNumbers: boolean): string {
  const where = ruleScope(allNumbers);
  return enabled
    ? `Pausar faz o agente parar de responder ${where}, sem desconectar o WhatsApp. As mensagens continuam chegando em Conversas.`
    : `Retome para o agente voltar a responder ${where}.`;
}

export function ignoreGroupsTitle(ignore: boolean): string {
  return ignore ? "Grupos ignorados" : "Grupos atendidos";
}

export function ignoreGroupsEffect(ignore: boolean, allNumbers: boolean): string {
  const where = ruleScope(allNumbers);
  return ignore
    ? `Mensagens de grupos são descartadas ${where}: o agente não responde e elas não entram em Conversas.`
    : `O agente também responde mensagens de grupos ${where}.`;
}
