/**
 * Decisões puras do cartão da API oficial da Meta: o que abre sozinho e o que
 * fica recolhido. Separadas da tela para ter teste.
 */
export type MetaConnectState = {
  /** O cadastro assistido (cadastro incorporado) está configurado no servidor. */
  assistedAvailable: boolean;
  connected: boolean;
  hasCredentials: boolean;
  /** A conexão atual veio do cadastro assistido. */
  usesEmbeddedSignup: boolean;
};

/**
 * O recolhível "Prefiro configurar manualmente" abre sozinho quando esconder
 * esconderia a única opção: sem cadastro assistido, ou com credenciais manuais
 * salvas e a conta fora do ar. Conectado, o cartão já está resumido.
 */
export function manualSetupOpenByDefault(s: MetaConnectState): boolean {
  if (s.connected) return false;
  if (!s.assistedAvailable) return true;
  return s.hasCredentials && !s.usesEmbeddedSignup;
}

/** Webhook e token só interessam a quem configurou à mão; o cadastro assistido faz sozinho. */
export function showTechnicalData(s: MetaConnectState): boolean {
  return !s.usesEmbeddedSignup && (s.connected || s.hasCredentials);
}
