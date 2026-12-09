/** Importável por client component. */

/**
 * Quem não deve abrir uma empresa nova: quem já tem conta, quem foi convidado
 * para uma equipe e a recepção, que entra pelo convite de quem já tem conta.
 */
export type SignupBlock = "has_account" | "invited" | "invited_no_mail" | "needs_invite";

export const SIGNUP_BLOCK_MESSAGES: Record<SignupBlock, string> = {
  has_account: "Você já tem conta com este e-mail.",
  invited: "Este e-mail foi convidado para uma equipe. Mandamos um link para ele: abra o e-mail para criar sua senha e entrar.",
  invited_no_mail: "Este e-mail foi convidado para uma equipe. Peça o link do convite a quem convidou você.",
  needs_invite: "Quem é da recepção entra pelo convite de quem já tem a conta. Peça para o responsável convidar este e-mail em Configurações, Equipe.",
};
