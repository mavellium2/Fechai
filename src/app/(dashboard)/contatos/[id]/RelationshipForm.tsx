"use client";

import { useActionState, useId, useState } from "react";
import { FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { SelectMenu } from "@/components/ui/select-menu";
import { useActionToast } from "@/components/ui/toast";
import { saveContactRelationship } from "./relationship-actions";
import { CONTACT_TYPES } from "@/modules/contacts/types";

export function RelationshipForm({ leadId, ownerUserId, users, origin, origins, originLabel, types, patient }: {
  leadId: string; ownerUserId: string; users: { id: string; name: string }[];
  origin: string;
  /** Vazio quando a origem foi comprovada pelo sistema e não se edita. */
  origins: { value: string; label: string }[]; originLabel: string;
  types: string[]; patient: boolean;
}) {
  const id = useId();
  const [owner, setOwner] = useState(ownerUserId);
  const [chosen, setChosen] = useState(origin);
  const [state, submit, pending] = useActionState(saveContactRelationship, null);
  useActionToast(state, pending, { entity: "contato", action: "update" });

  return (
    <form action={submit} className="space-y-4">
      <input type="hidden" name="leadId" value={leadId} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Responsável" htmlFor={`${id}-owner`} labelId={`${id}-owner-label`}>
          <SelectMenu name="ownerUserId" accent="signal" label="Responsável" labelledBy={`${id}-owner-label`} value={owner} onChange={setOwner}
            disabled={pending} options={[{ value: "", label: "Sem responsável" }, ...users.map((user) => ({ value: user.id, label: user.name }))]} />
        </Field>
        {origins.length > 0 ? (
          <Field label="Como conheceu" htmlFor={`${id}-origin`} labelId={`${id}-origin-label`}>
            <SelectMenu name="origin" accent="signal" label="Como conheceu" labelledBy={`${id}-origin-label`} value={chosen} onChange={setChosen}
              disabled={pending} options={[...(origins.some((item) => item.value === origin) ? [] : [{ value: origin, label: originLabel }]), ...origins]} />
          </Field>
        ) : (
          <div><p className="text-sm text-white/55">Como conheceu</p><p className="mt-1 text-sm text-white">{originLabel}</p></div>
        )}
      </div>
      <fieldset className="space-y-2" disabled={pending}>
        <legend className="text-sm text-white/55">Tipo de contato</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {[{ name: "patient", value: "on", label: "Paciente", checked: patient },
            ...CONTACT_TYPES.map(({ value, label }) => ({ name: "types", value, label, checked: types.includes(value) }))].map((item) => (
            <label key={item.label} className="flex items-center gap-2 text-sm text-white">
              <input type="checkbox" name={item.name} value={item.value} defaultChecked={item.checked} className="accent-signal" />
              {item.label}
            </label>
          ))}
        </div>
      </fieldset>
      <FormFeedback error={state?.ok === false ? state.error : undefined} />
      <Button type="submit" variant="action" loading={pending}>Salvar relacionamento</Button>
    </form>
  );
}
