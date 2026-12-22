import { isGoogleAuthConfigured } from "@/auth";
import { safeCallbackUrl } from "@/modules/auth/callback-url";
import { errorSuggestsSignup, loginErrorMessage } from "@/modules/auth/login-errors";
import { LoginForm } from "./LoginForm";

/**
 * A tela virou Server Component só para resolver o que o cliente não pode: se o
 * provider do Google está configurado (ler env no navegador não dá) e traduzir
 * o `?error=` que o NextAuth devolve depois de um OAuth malsucedido. O
 * formulário em si continua sendo client — ele tem estado.
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; reset?: string; convite?: string; callbackUrl?: string }>;
}) {
  const { error, reset, convite, callbackUrl } = await searchParams;

  return (
    <LoginForm
      googleEnabled={isGoogleAuthConfigured}
      callbackUrl={safeCallbackUrl(callbackUrl)}
      initialError={loginErrorMessage(error)}
      suggestSignup={errorSuggestsSignup(error)}
      notice={reset === "1" ? "Senha alterada. Entre com ela para continuar." : convite === "1" ? "Acesso criado. Entre com o e-mail do convite e a senha que você escolheu." : null}
    />
  );
}
