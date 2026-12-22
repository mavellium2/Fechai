"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { loginErrorMessage } from "@/modules/auth/login-errors";
import { VerificationCodeField } from "../VerificationCodeField";

export function GoogleVerificationForm() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const form = new FormData(event.currentTarget);
    const code = String(form.get("code") ?? "").trim();
    if (!code) {
      setError(loginErrorMessage("totp_required"));
      return;
    }

    setError(null);
    setPending(true);
    const result = await signIn("mfa-google", { code, redirect: false, redirectTo: "/inicio" }).catch(() => null);

    if (result?.code === "totp_expired") {
      router.replace("/login?error=totp_expired");
      return;
    }
    if (result?.code === "totp_setup") {
      router.replace("/configuracoes/seguranca?ativar=1");
      return;
    }
    if (result?.ok && !result.error) {
      router.replace("/inicio");
      router.refresh();
      return;
    }

    setError(loginErrorMessage(result?.code ?? result?.error ?? "login_unavailable"));
    setPending(false);
  }

  return (
    <div>
      <h1 className="font-display text-2xl font-bold text-ink">Verificação em duas etapas</h1>
      <p className="mt-1 text-sm text-neutral">Confirme o código para concluir a entrada com Google.</p>

      <form onSubmit={onSubmit} className="mt-8 space-y-4">
        <VerificationCodeField />
        {error && <Alert tone="danger">{error}</Alert>}
        <Button type="submit" variant="cta" className="w-full" loading={pending} loadingLabel="Verificando código">
          Verificar e entrar
        </Button>
      </form>

      <p className="mt-6 text-center text-sm">
        <Link href="/login" className="font-medium text-iris hover:underline">Voltar ao login</Link>
      </p>
    </div>
  );
}
