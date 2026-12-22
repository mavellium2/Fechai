/** Textos de `?erro=` ao voltar da conexão com o Instagram. Código desconhecido cai no genérico. */
const ERRORS: Record<string, string> = {
  indisponivel: "O Instagram não está disponível nesta instalação.",
  negado: "Você não autorizou o acesso no Instagram. Conecte de novo e aceite as permissões.",
  autorizacao:
    "O Instagram não aceitou a conexão. Confirme que a conta é profissional (comercial ou de criador) e tente de novo.",
  estado: "A conexão expirou antes de terminar. Clique em Conectar Instagram para começar de novo.",
  permissao: "Você não tem permissão para conectar o Instagram.",
  limite: "O Instagram pediu para aguardar um pouco. Tente de novo em alguns minutos.",
  outra_conta: "Esta conta do Instagram já está conectada a outra conta do Fechai.",
  webhook:
    "A conta foi conectada, mas não conseguimos ativar o recebimento de mensagens. Reconecte; se repetir, fale com o suporte.",
};

export const GENERIC_INSTAGRAM_ERROR = "Não foi possível conectar o Instagram. Tente de novo em instantes.";

export function instagramErrorMessage(code: string | undefined): string | null {
  if (!code) return null;
  return Object.hasOwn(ERRORS, code) ? ERRORS[code] : GENERIC_INSTAGRAM_ERROR;
}
