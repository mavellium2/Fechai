"use client";

import { useActionState, useId, useState } from "react";
import { FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { SelectMenu } from "@/components/ui/select-menu";
import { Switch } from "@/components/ui/switch";
import { useActionToast } from "@/components/ui/toast";
import { saveContactRelationship } from "./relationship-actions";

export function RelationshipForm({ leadId, ownerUserId, users, origin, origins, originLabel, optedOut, askedToStop }: {
  leadId: string; ownerUserId: string; users: { id: string; name: string }[];
  origin: string;
  /** Vazio quando a origem foi comprovada pelo sistema e não se edita. */
  origins: { value: string; label: string }[]; originLabel: string;
  optedOut: boolean; askedToStop: boolean;
}) {
  const id = useId();
  const [owner, setOwner] = useState(ownerUserId);
  const [chosen, setChosen] = useState(origin);
  const [stop, setStop] = useState(optedOut);
  const [state, submit, pending] = useActionState(saveContactRelationship, null);
  useActionToast(state, pending, { entity: "contato", action: "update" });

  return (
    <form action={submit} className="space-y-4">
      <input type="hidden" name="leadId" value={leadId} />
      <input type="hidden" name="optedOut" value={stop ? "on" : ""} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Responsável" htmlFor={`${id}-owner`} labelId={`${id}-owner-label`}>
          <SelectMenu name="ownerUserId" accent="signal" label="Responsável" labelledBy={`${id}-owner-label`} value={owner} onChange={setOwner}
            disabled={pending} options={[{ value: "", label: "Sem responsável" }, ...users.map((user) => ({ value: user.id, label: user.name }))]} />
        </Field>
        {origins.length > 0 ? (
          <Field label="Como chegou" htmlFor={`${id}-origin`} labelId={`${id}-origin-label`}>
            <SelectMenu name="origin" accent="signal" label="Como chegou" labelledBy={`${id}-origin-label`} value={chosen} onChange={setChosen}
              disabled={pending} options={[...(origin ? [] : [{ value: "", label: originLabel }]), ...origins]} />
          </Field>
        ) : (
          <div><p className="text-sm text-white/55">Como chegou</p><p className="mt-1 text-sm text-white">{originLabel}</p></div>
        )}
      </div>
      <div className="flex items-start gap-3">
        <Switch accent="signal" checked={stop} onCheckedChange={setStop} disabled={pending} label="Não enviar disparos" />
        <div className="min-w-0">
          <p className="text-sm font-medium text-white">Não enviar disparos</p>
          <p className="text-xs text-white/55">
            Sem disparos, pesquisa de satisfação nem follow-up. Lembretes de consulta e respostas da equipe continuam.
            {askedToStop && " Esta pessoa também pediu para parar na conversa, e isso continua valendo."}
          </p>
        </div>
      </div>
      <FormFeedback error={state?.ok === false ? state.error : undefined} />
      <Button type="submit" variant="action" loading={pending}>Salvar relacionamento</Button>
    </form>
  );
}
