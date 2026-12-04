"use client";

import { useActionState, useId, useState } from "react";
import { useActionToast } from "@/components/ui/toast";
import { FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordStrength } from "@/components/ui/password-strength";
import { SelectMenu } from "@/components/ui/select-menu";
import { generateStrongPassword, isStrongPassword } from "@/lib/password";
import { RevealInput } from "../RevealInput";
import { createMemberAction } from "./actions";

type Option = { value: string; label: string };
export type Access = { email: string; password: string };

/** Adicionar usuário direto: nome, e-mail e senha temporária (dentro do modal). */
export function CreateMemberForm({ roleOptions, units, onCreated }: {
  roleOptions: Option[];
  units: Option[];
  onCreated: (access: Access) => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [teamRole, setTeamRole] = useState("AGENT");
  const [unitIds, setUnitIds] = useState<string[]>([]);
  const [state, formAction, pending] = useActionState(
    async (prev: Awaited<ReturnType<typeof createMemberAction>> | null, formData: FormData) => {
      const result = await createMemberAction(prev, formData);
      if (result.ok) {
        onCreated({ email: String(formData.get("email")).trim().toLowerCase(), password: String(formData.get("password")) });
      }
      return result;
    },
    null,
  );
  useActionToast(state, pending, { entity: "usuário", action: "create" });
  const nameId = useId();
  const emailId = useId();
  const passwordId = useId();
  const roleLabelId = useId();
  const unitsLabelId = useId();
  // Dono e Admin veem todas as unidades: escolher unidade só vale para os outros papéis.
  const restricted = teamRole === "AGENT" || teamRole === "VIEWER";

  return (
    <form action={formAction} className="grid gap-4 sm:grid-cols-2">
      <Field label="Nome" htmlFor={nameId}>
        <Input {...fieldProps(nameId)} name="name" autoComplete="off" minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.currentTarget.value)} required />
      </Field>
      <Field label="E-mail" htmlFor={emailId} about="É o login da pessoa. Precisa ser um e-mail que ainda não entra no fechai.">
        <Input {...fieldProps(emailId)} name="email" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.currentTarget.value)} required />
      </Field>
      <div className="sm:col-span-2">
        <Field label="Senha temporária" htmlFor={passwordId} about="A pessoa entra com ela e é obrigada a criar a própria senha no primeiro acesso.">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <RevealInput {...fieldProps(passwordId)} name="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.currentTarget.value)} required />
            </div>
            <Button type="button" size="sm" variant="ghost" onClick={() => setPassword(generateStrongPassword((n) => crypto.getRandomValues(new Uint8Array(n)), 12))}>
              Gerar senha
            </Button>
          </div>
        </Field>
        {password && !isStrongPassword(password) && <PasswordStrength password={password} />}
      </div>
      <Field label="Cargo" htmlFor={`${roleLabelId}-menu`} labelId={roleLabelId}>
        <SelectMenu label="Cargo" labelledBy={roleLabelId} name="teamRole" value={teamRole} onChange={setTeamRole} options={roleOptions} />
      </Field>
      {units.length > 0 && restricted && (
        <Field label="Unidades" htmlFor={`${unitsLabelId}-menu`} labelId={unitsLabelId} about="Sem nenhuma marcada, a pessoa vê todas.">
          <SelectMenu multiple label="Unidades" labelledBy={unitsLabelId} name="unitIds" placeholder="Todas as unidades" value={unitIds} onChange={setUnitIds} options={units} />
        </Field>
      )}
      {/* Dentro de diálogo o erro também fica no formulário (ver TOASTS.md). */}
      <div className="sm:col-span-2"><FormFeedback error={state?.ok ? null : state?.error} /></div>
      <div className="flex justify-end sm:col-span-2">
        <Button type="submit" variant="soft" loading={pending} loadingLabel="Criando">Criar usuário</Button>
      </div>
    </form>
  );
}
