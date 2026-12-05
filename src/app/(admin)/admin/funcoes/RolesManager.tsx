"use client";

import { useId, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { ConfirmButton } from "@/components/ui/confirm-dialog";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { useSaveFeedback } from "@/components/ui/toast";
import { displayName, type JobRole } from "@/modules/client-profile/roles";
import { createRoleAction, deleteRoleAction, updateRoleAction } from "./actions";

type Row = JobRole & { used: number };

export function RolesManager({ roles }: { roles: Row[] }) {
  const [open, setOpen] = useState<{ role: Row | null } | null>(null);
  const removal = useSaveFeedback({ entity: "função", gender: "f", action: "delete" });
  return (
    <Card className="settings-surface p-5 lg:p-6">
      <CardTitle
        hint="Cada pessoa da equipe de um cliente pode ter várias funções. Com prefixo, a função aparece antes do nome."
        action={
          <Button type="button" size="sm" variant="soft" aria-haspopup="dialog" onClick={() => setOpen({ role: null })}>
            <Plus size={14} aria-hidden />
            Nova função
          </Button>
        }
      >
        Funções do sistema
      </CardTitle>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Funções (rolagem horizontal)">
        <table className="w-full min-w-[32rem] border-collapse text-left text-sm">
          <caption className="sr-only">Funções cadastradas</caption>
          <thead>
            <tr className="border-b border-white/10 text-xs text-white/55">
              {["Função", "Prefixo no nome", "Pessoas"].map((label) => <th key={label} scope="col" className="pb-2 pr-4 font-medium">{label}</th>)}
              <th scope="col" className="pb-2 text-right font-medium">Ações</th>
            </tr>
          </thead>
          <tbody>
            {roles.map((role) => (
              <tr key={role.id} onClick={() => setOpen({ role })} className="cursor-pointer border-t border-white/10 transition-colors first:border-t-0 hover:bg-white/5">
                <th scope="row" className="py-3 pr-4 font-medium text-white">
                  <button type="button" aria-haspopup="dialog" className="cursor-pointer rounded-control text-left focus-visible:ring-2 focus-visible:ring-iris">{role.name}</button>
                </th>
                <td className="py-3 pr-4 text-white/70">{[role.prefix, role.prefixFeminine].filter(Boolean).join(" / ") || "—"}</td>
                <td className="py-3 pr-4 tabular-nums text-white/70">{role.used}</td>
                <td className="py-1.5 text-right" onClick={(event) => event.stopPropagation()}>
                  <ConfirmButton size="sm" variant="ghost" disabled={role.used > 0 || removal.saving}
                    aria-label={`Excluir ${role.name}`}
                    title={role.used > 0 ? "Em uso: tire a função das pessoas antes" : "Excluir"}
                    confirm={{ title: `Excluir ${role.name}?`, description: "Ninguém está com essa função. Ela deixa de aparecer para todos os clientes.", confirmLabel: "Excluir função", tone: "danger" }}
                    onConfirm={async () => { await removal.run(() => deleteRoleAction(role.id)); }}>
                    <Trash2 size={15} aria-hidden />
                  </ConfirmButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open && <RoleModal key={open.role?.id ?? "new"} role={open.role} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function RoleModal({ role, onClose }: { role: Row | null; onClose: () => void }) {
  const save = useSaveFeedback({ entity: "função", gender: "f" });
  const id = useId();
  const [values, setValues] = useState({ name: role?.name ?? "", prefix: role?.prefix ?? "", prefixFeminine: role?.prefixFeminine ?? "" });
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(task: () => Promise<{ ok: boolean; error?: string; info?: string }>) {
    setError(null);
    const result = await save.run(task);
    if (result.ok) onClose();
    else setError("error" in result && typeof result.error === "string" ? result.error : "Não foi possível salvar.");
  }

  const input = (key: keyof typeof values, label: string, placeholder: string, maxLength: number) => (
    <Field label={label} htmlFor={`${id}-${key}`}>
      <Input {...fieldProps(`${id}-${key}`)} value={values[key]} placeholder={placeholder} maxLength={maxLength} autoComplete="off" required={key === "name"}
        onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))} />
    </Field>
  );
  const preview = (feminine: boolean) => displayName({ name: feminine ? "Ana" : "Calebe", jobRoleIds: ["x"], sex: feminine ? "feminino" : "masculino" },
    [{ id: "x", name: values.name, prefix: values.prefix.trim() || null, prefixFeminine: values.prefixFeminine.trim() || null }]);

  return (
    <Modal open onClose={onClose} size="wide" title={role ? "Editar função" : "Nova função"} description="Vale para todos os clientes.">
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void run(() => (role ? updateRoleAction(role.id, values) : createRoleAction(values))); }}>
        {input("name", "Nome da função", "Ex.: Doutor(a)", 60)}
        <div className="grid gap-4 sm:grid-cols-2">
          {input("prefix", "Prefixo no nome", "Ex.: Dr.", 20)}
          {input("prefixFeminine", "Prefixo feminino", "Ex.: Dra.", 20)}
        </div>
        <p className="text-sm text-white/60">
          {values.prefix.trim() || values.prefixFeminine.trim() ? <>Aparece como <strong className="font-medium text-white">{preview(false)}</strong> ou <strong className="font-medium text-white">{preview(true)}</strong>.</> : "Sem prefixo, o nome não muda."}
        </p>
        <FormFeedback error={error} />
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/10 pt-4">
          {role && (removing ? (
            <Button type="button" size="sm" variant="destructive" className="mr-auto" disabled={save.saving} onClick={() => void run(() => deleteRoleAction(role.id))}>Confirmar exclusão</Button>
          ) : (
            <Button type="button" size="sm" variant="ghost" className="mr-auto text-danger" disabled={role.used > 0} title={role.used > 0 ? "Em uso: tire a função das pessoas antes" : undefined} onClick={() => setRemoving(true)}>Excluir</Button>
          ))}
          <Button type="submit" variant="soft" loading={save.saving}>{role ? "Salvar alterações" : "Criar função"}</Button>
        </div>
      </form>
    </Modal>
  );
}
