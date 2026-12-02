"use client";

import { useActionState, useId, useState } from "react";
import { useActionToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { inviteMemberAction } from "./actions";

type Option = { value: string; label: string };

/** Convidar pessoa (SEG-06). Sem e-mail configurado, o link aparece para copiar. */
export function InviteForm({ roleOptions, units }: { roleOptions: Option[]; units: Option[] }) {
  const [state, formAction, pending] = useActionState(inviteMemberAction, null);
  useActionToast(state, pending, { entity: "convite", action: "create" });
  const emailId = useId();
  const roleLabelId = useId();
  const unitsLabelId = useId();
  const [teamRole, setTeamRole] = useState("AGENT");
  const [unitIds, setUnitIds] = useState<string[]>([]);
  // Dono e Admin veem todas as unidades: escolher unidade só vale para os outros papéis.
  const restricted = teamRole === "AGENT" || teamRole === "VIEWER";

  return (
    <form action={formAction} className="space-y-4">
      <Field label="E-mail" htmlFor={emailId} hint="Um e-mail que ainda não tem login no fechai.">
        <Input {...fieldProps(emailId, { hint: true })} name="email" type="email" autoComplete="off" required />
      </Field>
      <Field label="Papel" htmlFor={`${roleLabelId}-menu`} labelId={roleLabelId}>
        <SelectMenu label="Papel" labelledBy={roleLabelId} name="teamRole" value={teamRole} onChange={setTeamRole} options={roleOptions} />
      </Field>
      {units.length > 0 && restricted && (
        <Field label="Unidades" htmlFor={`${unitsLabelId}-menu`} labelId={unitsLabelId} hint="Sem nenhuma marcada, a pessoa vê todas.">
          <SelectMenu
            multiple
            label="Unidades"
            labelledBy={unitsLabelId}
            name="unitIds"
            placeholder="Todas as unidades"
            value={unitIds}
            onChange={setUnitIds}
            options={units}
          />
        </Field>
      )}
      <Button type="submit" loading={pending} loadingLabel="Convidando">Enviar convite</Button>
      {state?.ok && state.inviteUrl && (
        <div className="space-y-2 rounded-lg border border-white/10 p-3">
          <p className="text-sm text-white/70">Link do convite (vale por 72 horas, uma vez só):</p>
          <p className="break-all font-mono text-xs text-white/80">{state.inviteUrl}</p>
          <CopyButton value={state.inviteUrl} size="sm" variant="outline" label="Copiar link" />
        </div>
      )}
    </form>
  );
}
