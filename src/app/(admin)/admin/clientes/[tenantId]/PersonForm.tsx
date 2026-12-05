"use client";

import { useId, useRef, useState } from "react";
import { FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { useSaveFeedback } from "@/components/ui/toast";
import { useUnsavedChanges } from "@/components/ui/unsaved-changes";
import { maskPhone } from "@/lib/br-lead";
import { BUYING_ROLES, SEXES, type Person, type PersonInput } from "@/modules/client-profile/people";
import { dependsOnSex, displayName, prefixRole, type JobRole } from "@/modules/client-profile/roles";
import { createRoleAction } from "../../funcoes/actions";
import { removePersonAction, savePersonAction } from "./actions";
import { RolePicker } from "./RolePicker";

const UNSET = { value: "", label: "Não informado" };

/** Dados de uma pessoa: usado no modal de cadastro e em Informações, na página dela. */
export function PersonForm({ tenantId, person, otherContacts, roles, onSaved }: {
  tenantId: string;
  person: Person | null;
  /** Quantos contatos principais há além desta pessoa. */
  otherContacts: number;
  roles: JobRole[];
  /** Presente no modal: chamado depois de salvar ou remover. */
  onSaved?: () => void;
}) {
  const save = useSaveFeedback({ entity: "pessoa", gender: "f" });
  const id = useId();
  const login = Boolean(person?.userId);
  const positions = Array.from({ length: otherContacts + 1 }, (_, index) => ({ value: String(index + 1), label: index ? `${index + 1}º` : "1º · conquistar primeiro" }));
  const [values, setValues] = useState({
    name: person?.name ?? "",
    email: person?.email ?? "",
    phone: maskPhone(person?.phone ?? ""),
    jobRoleIds: person?.jobRoleIds ?? [],
    sex: person?.sex ?? "",
    birthDate: person?.birthDate ?? "",
    buyingRole: person?.buyingRole ?? "",
    contactRank: String(person?.contactRank ?? ""),
  });
  const [removing, setRemoving] = useState(false);
  // Função criada aqui já aparece, antes de a página recarregar.
  const [created, setCreated] = useState<JobRole[]>([]);
  const [creating, setCreating] = useState(false);
  const allRoles = [...roles, ...created.filter((role) => !roles.some((item) => item.id === role.id))];
  const titled = prefixRole(values.jobRoleIds, allRoles);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof typeof values>(key: K, value: (typeof values)[K]) => setValues((current) => ({ ...current, [key]: value }));

  const ref = useRef<HTMLFormElement>(null);
  const current = JSON.stringify(values);
  const [saved, setSaved] = useState(current);

  async function run(task: () => ReturnType<typeof savePersonAction>) {
    setError(null);
    const result = await save.run(task);
    if (result.ok) {
      setSaved(current);
      onSaved?.();
    } else setError("error" in result && typeof result.error === "string" ? result.error : "Não foi possível salvar.");
    return result;
  }
  const persist = () => run(() => savePersonAction(tenantId, { ...values, id: person?.id ?? null, userId: person?.userId ?? null } as PersonInput));
  // No modal, fechar já descarta; o aviso é para quem edita na página.
  useUnsavedChanges(!onSaved && current !== saved, "Informações da pessoa", ref, persist);

  async function createRole(name: string) {
    setError(null);
    setCreating(true);
    try {
      const result = await createRoleAction(name);
      if (!result.ok) { setError(result.error); return; }
      setCreated((current) => [...current, result.role]);
      setValues((current) => ({ ...current, jobRoleIds: [...new Set([...current.jobRoleIds, result.role.id])] }));
    } catch {
      setError("Não foi possível criar a função.");
    } finally {
      setCreating(false);
    }
  }

  const menu = (key: "buyingRole" | "sex", label: string, options: readonly { value: string; label: string }[]) => (
    <Field label={label} htmlFor={`${id}-${key}-menu`} labelId={`${id}-${key}`}>
      <SelectMenu label={label} labelledBy={`${id}-${key}`} value={values[key]} options={[UNSET, ...options]} onChange={(next) => set(key, next)} className="w-full" />
    </Field>
  );

  return (
    <form ref={ref} aria-label="Informações da pessoa" className="space-y-4" onSubmit={(event) => { event.preventDefault(); void persist(); }}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nome" htmlFor={`${id}-name`}>
          <Input {...fieldProps(`${id}-name`)} value={values.name} onChange={(e) => set("name", e.target.value)} disabled={login} minLength={2} maxLength={120} autoComplete="off" required />
        </Field>
        <Field label="E-mail" htmlFor={`${id}-email`}>
          <Input {...fieldProps(`${id}-email`)} type="email" value={values.email} onChange={(e) => set("email", e.target.value)} disabled={login} autoComplete="off" />
        </Field>
        <Field label="Telefone" htmlFor={`${id}-phone`}>
          <Input {...fieldProps(`${id}-phone`)} type="tel" value={values.phone} onChange={(e) => set("phone", maskPhone(e.target.value))} autoComplete="off" />
        </Field>
        <Field label="Data de nascimento" htmlFor={`${id}-birth`}>
          <Input {...fieldProps(`${id}-birth`)} type="date" min="1900-01-01" value={values.birthDate} onChange={(e) => set("birthDate", e.target.value)} />
        </Field>
        {menu("sex", "Sexo", SEXES)}
        {menu("buyingRole", "Na compra", BUYING_ROLES)}
        <Field label="Contato principal" htmlFor={`${id}-rank-menu`} labelId={`${id}-rank`} hint="A ordem de quem abordar. Quem estiver na posição escolhida desce uma.">
          <SelectMenu label="Contato principal" labelledBy={`${id}-rank`} value={values.contactRank} options={[{ value: "", label: "Não é" }, ...positions]} onChange={(next) => set("contactRank", next)} className="w-full" />
        </Field>
      </div>
      <Field label="Funções" htmlFor={`${id}-roles`}>
        <RolePicker id={`${id}-roles`} roles={allRoles} selected={values.jobRoleIds} disabled={creating}
          onChange={(next) => set("jobRoleIds", next)} onCreate={createRole} />
      </Field>
      {titled && (
        <p className="text-sm text-white/70">
          {dependsOnSex(titled) && !values.sex
            ? "Informe o sexo para o prefixo aparecer no nome."
            : <>Aparece como <strong className="font-medium text-white">{displayName({ ...values, sex: values.sex || null, name: values.name.trim() || "Nome" }, allRoles)}</strong></>}
        </p>
      )}
      <FormFeedback error={error} />
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/10 pt-4">
        {person?.id && !login && (removing ? (
          <Button type="button" size="sm" variant="destructive" className="mr-auto" disabled={save.saving} onClick={() => void run(() => removePersonAction(tenantId, person.id!))}>
            Confirmar remoção
          </Button>
        ) : (
          <Button type="button" size="sm" variant="ghost" className="mr-auto text-danger" onClick={() => setRemoving(true)}>Remover</Button>
        ))}
        <Button type="submit" variant="soft" loading={save.saving}>{person ? "Salvar alterações" : "Adicionar"}</Button>
      </div>
    </form>
  );
}
