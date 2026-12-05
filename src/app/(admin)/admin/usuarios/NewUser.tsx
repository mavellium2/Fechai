"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { KeyRound, Plus } from "lucide-react";
import { RevealInput } from "@/app/(dashboard)/configuracoes/RevealInput";
import { FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { PasswordStrength } from "@/components/ui/password-strength";
import { SelectMenu } from "@/components/ui/select-menu";
import { useSaveFeedback } from "@/components/ui/toast";
import { generateStrongPassword, isStrongPassword } from "@/lib/password";
import { TEAM_ROLE_LABELS } from "@/lib/permissions";
import { createClientUserAction, type NewUserInput } from "./actions";

type Props = {
  /** Conta fixa (ficha do cliente) ou a lista para escolher. */
  tenantId?: string;
  clients?: { value: string; label: string }[];
  /** Pessoa da ficha ganhando login. */
  person?: { id: string; name: string; email: string | null };
  label?: string;
};

const ROLES = Object.entries(TEAM_ROLE_LABELS).map(([value, label]) => ({ value, label }));

export function NewUser({ label = "Novo usuário", ...props }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" size="sm" variant="soft" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {props.person ? <KeyRound size={14} aria-hidden /> : <Plus size={14} aria-hidden />}
        {label}
      </Button>
      {open && <NewUserModal {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

function NewUserModal({ tenantId, clients, person, onClose }: Omit<Props, "label"> & { onClose: () => void }) {
  const id = useId();
  const feedback = useSaveFeedback({ entity: "usuário", action: "create" });
  const [values, setValues] = useState({ tenantId: tenantId ?? "", name: person?.name ?? "", email: person?.email ?? "", teamRole: "AGENT", password: "" });
  const set = (patch: Partial<typeof values>) => setValues((now) => ({ ...now, ...patch }));
  const [created, setCreated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  function close() {
    onClose();
    if (created) router.refresh();
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const result = await feedback.run(() => createClientUserAction({ ...values, teamRole: values.teamRole as NewUserInput["teamRole"], personId: person?.id ?? null }));
    if (result.ok) setCreated(true);
    else setError("error" in result && typeof result.error === "string" ? result.error : "Não foi possível criar o usuário.");
  }

  const access = `E-mail: ${values.email.trim().toLowerCase()}\nSenha temporária: ${values.password}`;
  const text = (key: "name" | "email", label: string, props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <Field label={label} htmlFor={`${id}-${key}`}>
      <Input {...fieldProps(`${id}-${key}`)} autoComplete="off" required value={values[key]} onChange={(e) => set({ [key]: e.target.value })} {...props} />
    </Field>
  );

  return (
    <Modal open onClose={close} size="wide" title={created ? "Usuário criado" : person ? `Criar acesso: ${person.name}` : "Novo usuário"}
      description={created ? "Passe o acesso para a pessoa. A senha não aparece de novo depois que você fechar." : "A pessoa entra com a senha temporária e cria a própria no primeiro acesso."}>
      {created ? (
        <div className="space-y-4">
          <p className="whitespace-pre-line break-all rounded-control border border-white/10 p-4 font-mono text-sm text-white">{access}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <CopyButton value={access} size="sm" variant="soft" label="Copiar acesso" />
            <Button type="button" size="sm" variant="ghost" onClick={close}>Concluir</Button>
          </div>
        </div>
      ) : (
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit}>
          {clients && (
            <Field label="Cliente" htmlFor={`${id}-client-menu`} labelId={`${id}-client`} className="sm:col-span-2">
              <SelectMenu label="Cliente" labelledBy={`${id}-client`} value={values.tenantId} className="w-full"
                options={[{ value: "", label: "Escolha o cliente" }, ...clients]} onChange={(next) => set({ tenantId: next })} />
            </Field>
          )}
          {text("name", "Nome", { minLength: 2, maxLength: 120 })}
          {text("email", "E-mail", { type: "email", maxLength: 160 })}
          <Field label="Cargo" htmlFor={`${id}-role-menu`} labelId={`${id}-role`}>
            <SelectMenu label="Cargo" labelledBy={`${id}-role`} value={values.teamRole} options={ROLES} className="w-full" onChange={(next) => set({ teamRole: next })} />
          </Field>
          <div>
            <Field label="Senha temporária" htmlFor={`${id}-password`}>
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <RevealInput {...fieldProps(`${id}-password`)} autoComplete="new-password" required value={values.password} onChange={(e) => set({ password: e.target.value })} />
                </div>
                <Button type="button" size="sm" variant="ghost" onClick={() => set({ password: generateStrongPassword((n) => crypto.getRandomValues(new Uint8Array(n)), 12) })}>Gerar</Button>
              </div>
            </Field>
            {values.password && !isStrongPassword(values.password) && <PasswordStrength password={values.password} />}
          </div>
          <div className="sm:col-span-2"><FormFeedback error={error} /></div>
          <div className="flex justify-end sm:col-span-2">
            <Button type="submit" variant="soft" loading={feedback.saving} loadingLabel="Criando">Criar usuário</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
