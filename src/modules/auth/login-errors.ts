/**
 * Tradução dos códigos de erro que chegam em `/login?error=`.
 *
 * Parte vem do NextAuth (OAuthSignin, AccessDenied…), parte é nossa, devolvida
 * pelo callback `signIn` do Google. Uma mensagem em inglês vazando na tela é
 * pior do que um erro genérico: a pessoa não sabe o que fazer com "AccessDenied".
 *
 * Toda mensagem termina dizendo o próximo passo — erro sem saída deixa a pessoa
 * presa na tela de login.
 */
const MESSAGES: Record<string, string> = {
  // Bloqueio do admin. A mensagem NÃO diz "tente mais tarde" como a do freio
  // automático: esperar não resolve, e mandar a pessoa esperar por algo que
  // não passa sozinho é a pior saída possível. Também não explica o motivo —
  // quem foi bloqueado por atacar não precisa de um relatório do que
  // detectamos, e quem foi bloqueado por engano resolve falando com o suporte.
  ip_blocked:
    "Este acesso está bloqueado. Se você acha que é um engano, fale com o suporte.",
  // SEG-06: a clínica desativou o acesso desta pessoa. Só aparece para quem
  // acertou a senha (ou entrou pelo Google), então não revela se o e-mail existe.
  inactive:
    "Seu acesso a esta clínica foi desativado. Fale com o responsável pela conta.",
  google_no_account:
    "Nenhuma conta do fechai usa esse e-mail do Google. Crie sua conta primeiro — leva menos de um minuto.",
  google_unverified:
    "O Google não confirmou esse endereço de e-mail. Entre com e-mail e senha.",
  OAuthAccountNotLinked:
    "Esse e-mail já entra por outro caminho. Use e-mail e senha para acessar.",
  OAuthSignin: "Não deu para iniciar o login com o Google. Tente de novo.",
  OAuthCallback: "O Google não concluiu o login. Tente de novo.",
  OAuthCallbackError: "O Google não concluiu o login. Tente de novo.",
  AccessDenied: "Você cancelou a permissão no Google, então não entramos na conta.",
  Configuration:
    "Login com Google indisponível: falta configuração no servidor. Use e-mail e senha.",
  Verification: "Esse link já foi usado ou expirou. Peça um novo.",
  totp_unavailable: "Não foi possível continuar a ativação. Entre de novo ou fale com o responsável pela conta.",
  totp_required: "Informe o código do autenticador ou um código de recuperação.",
  totp_invalid: "Esse código é inválido, já foi usado ou expirou. Tente com outro código.",
  totp_blocked: "Muitas tentativas de verificação. Aguarde alguns minutos e tente novamente.",
  totp_expired: "Esta verificação expirou. Volte ao login e tente novamente.",
  login_unavailable: "Não foi possível concluir o login agora. Tente novamente.",
};

export function loginErrorMessage(code?: string | null): string | null {
  if (!code) return null;
  return MESSAGES[code] ?? "Não foi possível concluir o login. Tente de novo.";
}

/** O erro do Google que tem como próximo passo o cadastro, não o suporte. */
export function errorSuggestsSignup(code?: string | null): boolean {
  return code === "google_no_account";
}
