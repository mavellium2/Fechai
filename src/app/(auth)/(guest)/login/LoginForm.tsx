"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import posthog from "posthog-js";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { TypingToCheck } from "@/components/ui/TypingToCheck";
import { EmailField, PasswordField } from "../../_components/fields";
import { useAvisaPalco } from "../../_components/palco/avisos";
import { GoogleButton } from "./GoogleButton";
import { VerificationCodeField } from "./VerificationCodeField";
import { loginBlockStatus } from "./actions";
import { loginErrorMessage } from "@/modules/auth/login-errors";

type Phase = "idle" | "loading" | "done";

const CREDENTIALS_ERROR = "E-mail ou senha não conferem. Confira os dados e tente de novo.";

export function LoginForm({
  googleEnabled,
  callbackUrl,
  initialError,
  suggestSignup,
  notice,
}: {
  googleEnabled: boolean;
  /** Página pedida antes do login, já validada no servidor. */
  callbackUrl: string | null;
  initialError: string | null;
  suggestSignup: boolean;
  notice: string | null;
}) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("idle");
  const [formError, setFormError] = useState<string | null>(initialError);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [needsVerification, setNeedsVerification] = useState(false);
  // Aviso do freio de tentativas: vive separado do erro porque acompanha o
  // erro em vez de substituí-lo ("a senha não confere" E "falta pouco para
  // bloquear" são as duas coisas que a pessoa precisa saber).
  const [throttleWarning, setThrottleWarning] = useState<string | null>(null);
  const submitDisabled = phase !== "idle" || (blocked && !needsVerification);
  useAvisaPalco(phase, formError, throttleWarning);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (emailError || submitDisabled) return;

    const form = new FormData(e.currentTarget);
    const email = String(form.get("email"));
    const code = String(form.get("code") ?? "").trim();

    if (needsVerification && !code) {
      setFormError(loginErrorMessage("totp_required"));
      return;
    }

    setFormError(null);
    setThrottleWarning(null);
    setPhase("loading");

    const result = await signIn("credentials", {
      email,
      password: String(form.get("password")),
      ...(code ? { code } : {}),
      redirect: false,
    }).catch(() => null);

    if (!result) {
      setFormError(loginErrorMessage("login_unavailable"));
      setPhase("idle");
      return;
    }

    if (result.code === "totp_setup") {
      router.replace("/configuracoes/seguranca?ativar=1");
      return;
    }

    if (result.code === "totp_required") {
      setNeedsVerification(true);
      setPhase("idle");
      return;
    }

    if (!result.ok || result.error) {
      // Senha certa, acesso desativado pela clínica (SEG-06): o servidor só
      // manda este código para quem acertou a senha.
      if (result.code === "inactive") {
        setFormError(loginErrorMessage("inactive"));
        setPhase("idle");
        return;
      }
      // O NextAuth devolve um erro genérico de propósito (não conta ao cliente
      // se o e-mail existe). O motivo real — bloqueio por tentativas — só sai
      // desta consulta, senão a pessoa ficaria tentando a senha certa sem
      // entender por que não entra.
      const factorError = result.code === "totp_invalid" || result.code === "totp_blocked";
      const status = await loginBlockStatus(email, needsVerification || factorError)
        .catch(() => ({ blocked: false, message: null }));
      setBlocked(status.blocked);
      if (factorError) setNeedsVerification(true);
      const message = factorError ? loginErrorMessage(result.code) : CREDENTIALS_ERROR;
      setFormError(status.blocked ? null : message);
      setThrottleWarning(status.message);
      setPhase("idle");
      return;
    }

    setPhase("done");
    // Volta para a página pedida; sem ela, superadmin vai para o painel dele e
    // usuário comum para o dashboard.
    const session = await fetch("/api/auth/session").then((r) => r.json()).catch(() => null);
    if (session?.user?.id) {
      posthog.identify(session.user.id, {
        role: session.user.role,
      });
      posthog.capture("user_logged_in", { role: session.user.role });
    }
    const dest = callbackUrl ?? (session?.user?.role === "SUPERADMIN" ? "/admin/clientes" : "/inicio");
    setTimeout(() => {
      router.push(dest);
      router.refresh();
    }, 450);
  }

  return (
    <div>
      <h1 className="font-display text-2xl font-bold text-ink">Entrar</h1>
      <p className="mt-1 text-sm text-neutral">Seu agente continua trabalhando — veja o painel.</p>

      {notice && (
        <Alert tone="success" className="mt-6">
          {notice}
        </Alert>
      )}

      <form onSubmit={onSubmit} noValidate className="mt-8 space-y-4">
        <EmailField
          error={emailError}
          onValidate={setEmailError}
          onValueChange={() => {
            if (!needsVerification) return;
            setNeedsVerification(false);
            setFormError(null);
            setThrottleWarning(null);
            setBlocked(false);
          }}
          autoFocus
        />

        <div>
          <PasswordField autoComplete="current-password" />
          <div className="mt-2 text-right">
            <Link
              href="/esqueci-senha"
              className="rounded-control text-sm font-medium text-iris hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
            >
              Esqueci minha senha
            </Link>
          </div>
        </div>

        {needsVerification && <VerificationCodeField />}

        {formError && (
          <Alert tone="danger">
            {formError}
            {suggestSignup && formError === initialError && (
              <>
                {" "}
                <Link href="/cadastro" className="font-medium underline">
                  Criar conta
                </Link>
              </>
            )}
          </Alert>
        )}

        {throttleWarning && (
          <Alert tone={blocked ? "danger" : "warn"}>
            {throttleWarning}
            {blocked && !needsVerification && (
              <>
                {" "}
                <Link href="/esqueci-senha" className="font-medium underline">
                  Redefinir senha
                </Link>
              </>
            )}
          </Alert>
        )}

        <Button
          type="submit"
          variant="cta"
          className="w-full"
          disabled={submitDisabled}
        >
          {phase === "idle" ? (
            needsVerification ? "Verificar e entrar" : "Entrar"
          ) : (
            <TypingToCheck state={phase === "done" ? "done" : "typing"} size={18} doneColor="white" />
          )}
        </Button>
      </form>

      {googleEnabled && (
        <>
          <div className="my-6 flex items-center gap-3" aria-hidden>
            <span className="h-px flex-1 bg-ink/10" />
            <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-neutral">ou</span>
            <span className="h-px flex-1 bg-ink/10" />
          </div>

          <GoogleButton disabled={phase !== "idle"} callbackUrl={callbackUrl} />

          <p className="mt-3 text-center text-xs leading-relaxed text-neutral">
            O Google entra em contas que já existem. Ainda não tem uma? Faça o cadastro.
          </p>
        </>
      )}

      <p className="mt-6 text-center text-sm text-neutral">
        Não tem conta?{" "}
        <Link href="/cadastro" className="font-medium text-iris hover:underline">
          Criar agora
        </Link>
      </p>
    </div>
  );
}
