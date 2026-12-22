import { signIn } from "next-auth/react";
import posthog from "posthog-js";
import type { FormState } from "./signup-form";

/** Cria a conta e já entra nela. Lança com a mensagem que a tela mostra. */
export async function createAccount(form: FormState): Promise<void> {
  const res = await fetch("/api/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(form),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error ?? "Não conseguimos criar sua conta. Tente de novo.");
  }
  const result = await signIn("credentials", {
    email: form.email,
    password: form.password,
    redirect: false,
  });
  if (result?.error)
    throw new Error("Conta criada, mas o login falhou — entre pela tela de login.");
  const session = await fetch("/api/auth/session").then((r) => r.json()).catch(() => null);
  if (session?.user?.id) {
    posthog.identify(session.user.id, {
      role: session.user.role,
    });
    posthog.capture("account_registered", { role: session.user.role });
  }
}
