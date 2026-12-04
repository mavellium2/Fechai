"use client";

import { useActionState, useId, useState } from "react";
import { useActionToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { Field, fieldProps } from "@/components/ui/field";
import { PasswordStrength } from "@/components/ui/password-strength";
import { MIN_PASSWORD_LENGTH } from "@/lib/password";
import { changePassword } from "./actions";
import { RevealInput } from "./RevealInput";
import { UnsavedForm } from "@/components/ui/unsaved-changes";

export function PasswordForm({ currentLabel = "Senha atual" }: { currentLabel?: string }) {
  const [state, formAction, pending] = useActionState(changePassword, null);
  useActionToast(state, pending, { entity: "senha", gender: "f", action: "update" });
  // Só para alimentar a checklist de força — o valor enviado sai do FormData.
  const [newPassword, setNewPassword] = useState("");
  const currentId = useId();
  const newId = useId();
  const confirmId = useId();

  /*
   * Sucesso limpa o formulário: senha antiga e nova não podem continuar
   * legíveis na tela depois de trocadas. Em vez de um efeito com `reset()`
   * (que dispararia `setState` dentro do efeito, além de não zerar o campo
   * controlado), a `key` remonta o formulário inteiro — os campos não
   * controlados voltam a vazio sozinhos e o controlado é zerado abaixo.
   */
  const [lastCleared, setLastCleared] = useState<typeof state>(null);
  const [clearCount, setClearCount] = useState(0);
  if (state?.ok && state !== lastCleared) {
    setLastCleared(state);
    setClearCount((c) => c + 1); // contador, não booleano: a 2ª troca também precisa remontar
    setNewPassword("");
  }

  return (
    <UnsavedForm key={clearCount} action={formAction} result={state} label="Senha" className="space-y-5">
      <Field label={currentLabel} htmlFor={currentId}>
        <RevealInput
          {...fieldProps(currentId)}
          name="currentPassword"
          autoComplete="current-password"
          required
        />
      </Field>

      <div>
        <Field label="Nova senha" htmlFor={newId}>
          <RevealInput
            {...fieldProps(newId)}
            name="newPassword"
            autoComplete="new-password"
            minLength={MIN_PASSWORD_LENGTH}
            value={newPassword}
            onChange={(e) => setNewPassword(e.currentTarget.value)}
            required
          />
        </Field>
        <PasswordStrength password={newPassword} />
      </div>

      <Field label="Confirmar nova senha" htmlFor={confirmId}>
        <RevealInput
          {...fieldProps(confirmId)}
          name="confirmPassword"
          autoComplete="new-password"
          minLength={MIN_PASSWORD_LENGTH}
          required
        />
      </Field>

      <div className="flex justify-end">
        <Button type="submit" variant="soft" loading={pending} loadingLabel="Alterando senha">
          Alterar senha
        </Button>
      </div>
    </UnsavedForm>
  );
}
