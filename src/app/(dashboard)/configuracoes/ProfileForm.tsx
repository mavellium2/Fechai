"use client";

import { useActionState, useId } from "react";
import { useActionToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { updateProfile } from "./actions";
import { UnsavedForm } from "@/components/ui/unsaved-changes";

export function ProfileForm({ name, email }: { name: string; email: string }) {
  const [state, formAction, pending] = useActionState(updateProfile, null);
  useActionToast(state, pending, { entity: "perfil", action: "update" });
  const nameId = useId();
  const emailId = useId();

  return (
    <UnsavedForm action={formAction} result={state} label="Perfil" className="space-y-4">
      <div className="grid items-start gap-4 md:grid-cols-2">
        <Field label="Nome" htmlFor={nameId}>
          <Input {...fieldProps(nameId)} name="name" defaultValue={name} placeholder="Como você quer ser chamado" required />
        </Field>

        <Field label="E-mail" htmlFor={emailId} about="Usado para entrar na conta — não pode ser alterado por aqui.">
          <Input {...fieldProps(emailId)} value={email} disabled readOnly />
        </Field>
      </div>

      <div className="flex justify-end">
        <Button type="submit" variant="soft" loading={pending} loadingLabel="Salvando perfil">
          Salvar alterações
        </Button>
      </div>
    </UnsavedForm>
  );
}
