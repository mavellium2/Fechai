"use client";

import { useActionState } from "react";
import { ContactProfileFields } from "@/components/contacts/ContactProfileFields";
import { PersonalFields } from "@/components/contacts/PersonalFields";
import { FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useActionToast } from "@/components/ui/toast";
import { UnsavedForm } from "@/components/ui/unsaved-changes";
import type { PersonalValues } from "@/modules/contacts/personal";
import type { ContactProfileData } from "@/modules/crm/contact-profile-shape";
import { saveContactInformation } from "../actions";

export function ContactForm({ leadId, data, personal, saidAddress }: { leadId: string; data: ContactProfileData; personal: PersonalValues; saidAddress: string | null }) {
  const [state, formAction, pending] = useActionState(saveContactInformation, null);
  useActionToast(state, pending, { entity: "contato", action: "update" });

  return (
    <UnsavedForm label="Informações do contato" result={state} action={formAction} className="space-y-4">
      <input type="hidden" name="leadId" value={leadId} />
      <ContactProfileFields idPrefix="perfil-contato" data={data} nameFields={<PersonalFields idPrefix="perfil-contato" initial={personal} saidAddress={saidAddress} />} />
      <FormFeedback error={state?.error} />
      <div className="flex justify-end">
        <Button type="submit" variant="soft" loading={pending} loadingLabel="Salvando contato">Salvar alterações</Button>
      </div>
    </UnsavedForm>
  );
}
