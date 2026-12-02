"use client";

import { useActionState, useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { LabeledField } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordStrength } from "@/components/ui/password-strength";
import { MIN_PASSWORD_LENGTH } from "@/lib/password";
import { PasswordField } from "../_components/fields";
import { acceptInviteAction, type AcceptInviteState } from "./actions";

export function AcceptInviteForm({ token, email, clinicName, role }: {
  token: string;
  email: string;
  clinicName: string;
  role: string;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState<AcceptInviteState, FormData>(acceptInviteAction, null);
  const nameId = useId();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const mismatch = confirm.length > 0 && confirm !== password;

  useEffect(() => {
    // O login mostra "Senha criada" e a pessoa entra com o e-mail do convite.
    if (state?.ok) router.replace("/login?convite=1");
  }, [state?.ok, router]);

  return (
    <div>
      <h1 className="font-display text-2xl font-bold text-ink">Entrar na equipe</h1>
      <p className="mt-1 text-sm leading-relaxed text-neutral">
        Você foi convidado para a equipe de <span className="font-medium text-ink">{clinicName}</span> no fechai, como{" "}
        <span className="font-medium text-ink">{role}</span>.
      </p>
      <p className="mt-1 text-sm text-neutral">
        E-mail de acesso: <span className="break-all font-medium text-ink">{email}</span>
      </p>

      <form action={formAction} className="mt-8 space-y-4">
        <input type="hidden" name="token" value={token} />

        <LabeledField label="Seu nome" htmlFor={nameId}>
          <Input id={nameId} name="name" autoComplete="name" maxLength={120} required />
        </LabeledField>

        <div>
          <PasswordField
            label="Crie uma senha"
            autoComplete="new-password"
            minLength={MIN_PASSWORD_LENGTH}
            hint="Só você vai saber. Ela vale apenas para esta clínica."
            value={password}
            onValueChange={setPassword}
          />
          <PasswordStrength password={password} />
        </div>

        <PasswordField
          label="Repita a senha"
          name="confirmPassword"
          autoComplete="new-password"
          value={confirm}
          onValueChange={setConfirm}
          error={mismatch ? "As duas senhas precisam ser iguais." : null}
        />

        {state?.error && <Alert tone="danger">{state.error}</Alert>}

        <Button
          type="submit"
          variant="cta"
          className="w-full"
          disabled={mismatch || password.length === 0}
          loading={pending}
          loadingLabel="Criando o seu acesso"
        >
          Criar acesso
        </Button>
      </form>
    </div>
  );
}
