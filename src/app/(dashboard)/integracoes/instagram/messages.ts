/** Textos de `?erro=` ao voltar da conexão com o Instagram. Código desconhecido cai no genérico. */
const ERRORS: Record<string, string> = {
  acesso_negado: "Você não autorizou o acesso no Instagram. Conecte de novo e aceite as permissões.",
  cancelado: "Você não autorizou o acesso no Instagram. Conecte de novo e aceite as permissões.",
  conta_nao_profissional:
    "Esta conta do Instagram não é profissional. Mude para conta comercial ou de criador e tente de novo.",
  ja_conectada: "Esta conta do Instagram já está conectada a outra conta do Fechai.",
  estado_invalido: "A conexão expirou antes de terminar. Clique em Conectar Instagram para começar de novo.",
  expirado: "A conexão expirou antes de terminar. Clique em Conectar Instagram para começar de novo.",
  indisponivel: "O Instagram não está disponível nesta instalação.",
  sem_permissao: "Você não tem permissão para conectar o Instagram.",
};

export const GENERIC_INSTAGRAM_ERROR = "Não foi possível conectar o Instagram. Tente de novo em instantes.";

export function instagramErrorMessage(code: string | undefined): string | null {
  if (!code) return null;
  return Object.hasOwn(ERRORS, code) ? ERRORS[code] : GENERIC_INSTAGRAM_ERROR;
}
