"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import posthog from "posthog-js";
import { PersonalFields } from "@/components/contacts/PersonalFields";
import { FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useActionToast } from "@/components/ui/toast";
import { UnsavedForm } from "@/components/ui/unsaved-changes";
import { personalValues } from "@/modules/contacts/personal";
import { formatBlockedPhoneInput as formatPhoneInput } from "@/modules/whatsapp/blocklist-input";
import { addContact } from "../actions";

const EMPTY = personalValues(null, {});

export function NewContactForm() {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(addContact, null);
  useActionToast(state, pending, { entity: "contato", action: "create" });
  const [phone, setPhone] = useState("");

  // Número que já existia também leva ao perfil dele.
  useEffect(() => {
    if (state?.ok && state.id) router.replace(`/contatos/${state.id}`);
  }, [state, router]);

  return (
    <UnsavedForm label="Novo contato" result={state} action={formAction} className="space-y-4"
      onSubmit={() => posthog.capture("contact_creation_submitted")}>
      <PersonalFields idPrefix="novo-contato" initial={EMPTY}>
        <Field label="Telefone" htmlFor="novo-contato-phone" className="md:col-span-6">
          <Input {...fieldProps("novo-contato-phone")} name="phone" inputMode="tel" autoComplete="tel" required placeholder="(11) 99999-9999"
            value={phone} onChange={(event) => setPhone(formatPhoneInput(event.target.value))} />
        </Field>
      </PersonalFields>
      <FormFeedback error={state?.error} />
      <div className="flex justify-end">
        <Button type="submit" variant="soft" loading={pending || state?.ok} loadingLabel="Adicionando contato">Adicionar contato</Button>
      </div>
    </UnsavedForm>
  );
}
