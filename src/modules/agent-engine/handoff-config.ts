/**
 * Configuração da ação "Transferir para humano", guardada em `TenantAction.config`
 * (chave `handoff_human`) — mesmo padrão de `follow-up/config.ts` para
 * "Follow-up automático" e `scheduling/config.ts` para "Agendar horário".
 *
 * Quando `notifyGroup` está ligado, a equipe recebe um aviso num grupo fixo do
 * WhatsApp (cadastrado aqui pelo `groupId`) no momento em que a conversa vira
 * "precisa de você" — reação do atendente ou a tool `handoff_human` chamada
 * pelo agente. O grupo é o mesmo para toda transferência
 * deste agente (não um grupo novo por atendimento): normalmente é o grupo onde
 * a equipe de atendimento já está.
 */
export type HandoffConfig = {
  /** Avisar a equipe no grupo interno, sem adicionar o contato. */
  notifyGroup: boolean;
  /** JID do grupo (`...@g.us`), escolhido na lista de grupos do número ou colado à mão. */
  groupId: string | null;
  /** Nome do grupo quando foi escolhido na lista. Só exibição: quem vale é o `groupId`. */
  groupName: string | null;
  /**
   * Quando o agente deve transferir e avisar a equipe no grupo, nas
   * palavras do dono da conta. Vai para a descrição da tool `handoff_human`
   * (`handoffToolDescription`). Vazio: o agente decide sozinho, como antes.
   */
  groupReason: string;
  /**
   * O que a IA faz enquanto a conversa espera alguém da equipe (CRM-06):
   * `continue` (padrão, o comportamento de sempre) ou `pause` (para de
   * responder até alguém devolver a conversa para o agente).
   */
  whileWaiting: HandoffWhileWaiting;
};

export type HandoffWhileWaiting = "continue" | "pause";

export const MAX_GROUP_NAME = 100;
export const MAX_GROUP_REASON = 500;

export const DEFAULT_HANDOFF_CONFIG: HandoffConfig = {
  notifyGroup: false,
  groupId: null,
  groupName: null,
  groupReason: "",
  whileWaiting: "continue",
};

/** Aceita o JID completo (`120363...@g.us`) ou só os dígitos, e normaliza. */
export function normalizeGroupId(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withSuffix = trimmed.endsWith("@g.us") ? trimmed : `${trimmed}@g.us`;
  const digits = withSuffix.slice(0, -"@g.us".length);
  // JID de grupo é dígitos, opcionalmente com "-" (grupos antigos da Evolution).
  if (!/^\d[\d-]*$/.test(digits)) return null;
  return withSuffix;
}

/**
 * Lê o Json cru do banco com default. Nunca lança: config pode ser null (ação
 * recém-criada), de antes deste campo existir, ou editada à mão.
 */
export function parseHandoffConfig(raw: unknown): HandoffConfig {
  const c = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const groupId =
    typeof c.groupId === "string" ? normalizeGroupId(c.groupId) : null;
  const groupName =
    groupId && typeof c.groupName === "string" && c.groupName.trim()
      ? c.groupName.trim().slice(0, MAX_GROUP_NAME)
      : null;
  return {
    // Sem grupo cadastrado, a opção não pode estar ligada — evita um toggle
    // "ligado" que na prática não envia nenhum aviso. A chave antiga é lida
    // apenas para preservar a opção e o grupo já configurados, nunca convites.
    notifyGroup: (typeof c.notifyGroup === "boolean" ? c.notifyGroup : c.addToGroup === true) && Boolean(groupId),
    groupId,
    groupName,
    groupReason:
      typeof c.groupReason === "string" ? c.groupReason.trim().slice(0, MAX_GROUP_REASON) : "",
    // Só "pause" explícito pausa: valor ausente, antigo ou estranho mantém a IA
    // respondendo, que é o que toda conta fazia antes desta opção existir.
    whileWaiting: c.whileWaiting === "pause" ? "pause" : "continue",
  };
}

/** Resumo em uma linha — usado no card da ação, fechado. */
export function describeHandoff(cfg: HandoffConfig): string {
  const pause = cfg.whileWaiting === "pause" ? " e pausa a IA" : "";
  if (!cfg.notifyGroup || !cfg.groupId) return `marca a conversa como “precisa de você”${pause}`;
  return cfg.groupName
    ? `também avisa a equipe no grupo “${cfg.groupName}”${pause}`
    : `também avisa a equipe em um grupo do WhatsApp${pause}`;
}

const HANDOFF_TOOL_BASE = "Transfere a conversa para um atendente humano. Use quando o contato pedir uma pessoa, quando houver uma pergunta que você não pode responder com a base disponível ou quando a equipe precisar tomar uma decisão. Não marque prioridade apenas porque o contato demonstrou interesse.";

/**
 * Descrição da tool `handoff_human` que o LLM lê. É por ela que o motivo
 * escrito pelo dono chega ao agente: sem isso, "quando mandar para o grupo"
 * dependia de alguém lembrar de repetir a regra na persona.
 *
 * "Use sempre que" e não "use só quando": o motivo acrescenta um gatilho, não
 * proíbe os outros — quem pede para falar com uma pessoa continua sendo
 * transferido. Só vale com o grupo ligado, porque o campo mora dentro dessa
 * opção na tela; desligada, o texto fica guardado e sem efeito.
 */
export function handoffToolDescription(cfg?: HandoffConfig): string {
  // Com a pausa, esta é a última resposta da IA na conversa: ela precisa saber
  // disso para despedir-se em vez de prometer o que não vai mais responder.
  const pause = cfg?.whileWaiting === "pause"
    ? " Depois de transferir, você não responde mais nesta conversa até a equipe devolvê-la: diga ao contato que alguém da equipe vai continuar o atendimento."
    : "";
  if (!cfg?.notifyGroup || !cfg.groupId) return `${HANDOFF_TOOL_BASE}${pause}`;
  const reason = cfg.groupReason.replace(/\s+/g, " ").replace(/[\s.;]+$/, "");
  const trigger = reason ? ` Use sempre que: ${reason}.` : "";
  return `${HANDOFF_TOOL_BASE}${trigger} Ao transferir, envia um aviso com nome, número, origem, resumo e motivo ao grupo interno da equipe no WhatsApp. O contato nunca é adicionado ao grupo. Informe no motivo o que o contato quer e por que precisa de prioridade.${pause}`;
}
