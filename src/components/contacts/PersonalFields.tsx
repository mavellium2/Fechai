"use client";

import { useRef, useState } from "react";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { lookupCep } from "@/lib/br-address";
import { isValidCep, maskCep, onlyDigits } from "@/lib/br-lead";
import { SEXES, type PersonalValues } from "@/modules/contacts/personal";

const SEX_OPTIONS = [{ value: "", label: "Não informado" }, ...SEXES];

/**
 * Informações da pessoa do contato, dentro de um `<form>`. O CEP preenche o
 * endereço (ViaCEP); tudo continua editável. `children` entra depois do nome.
 */
export function PersonalFields({ idPrefix, initial, saidAddress, children }: {
  idPrefix: string; initial: PersonalValues;
  /** O endereço nas palavras do contato, para conferir o que foi preenchido. */
  saidAddress?: string | null;
  children?: React.ReactNode;
}) {
  const [values, setValues] = useState<PersonalValues>({ ...initial, zipCode: maskCep(initial.zipCode) });
  const [cepStatus, setCepStatus] = useState<"idle" | "loading" | "notfound">("idle");
  /** Só a resposta da busca mais recente vale. */
  const run = useRef(0);
  const set = (key: keyof PersonalValues, value: string) => setValues((current) => ({ ...current, [key]: value }));

  async function changeCep(typed: string) {
    const zipCode = maskCep(typed);
    const changed = onlyDigits(zipCode) !== onlyDigits(values.zipCode);
    set("zipCode", zipCode);
    if (!changed) return;
    const attempt = ++run.current;
    if (!isValidCep(zipCode)) { setCepStatus("idle"); return; }
    setCepStatus("loading");
    const found = await lookupCep(zipCode);
    if (run.current !== attempt) return;
    setCepStatus(found ? "idle" : "notfound");
    if (!found) return;
    // CEP de cidade inteira vem sem rua e bairro: o que já estava digitado fica.
    setValues((current) => ({ ...current, street: found.street || current.street, neighborhood: found.neighborhood || current.neighborhood, city: found.city, state: found.state }));
  }

  const field = (key: keyof PersonalValues, label: string, props: React.ComponentProps<typeof Input> = {}, optional = true, className?: string) => {
    const id = `${idPrefix}-${key}`;
    return (
      <Field label={label} htmlFor={id} optional={optional} className={className}>
        <Input {...fieldProps(id)} name={key} autoComplete="off" value={values[key]} onChange={(event) => set(key, event.target.value)} {...props} />
      </Field>
    );
  };

  return (
    <div className="grid items-start gap-4 md:grid-cols-6">
      {field("firstName", "Nome", { required: true, maxLength: 80 }, false, "md:col-span-3")}
      {field("lastName", "Sobrenome", { maxLength: 80 }, true, "md:col-span-3")}
      {children}
      {field("birthDate", "Data de nascimento", { type: "date", min: "1900-01-01" }, true, "md:col-span-3")}
      <Field label="Sexo" htmlFor={`${idPrefix}-sex`} labelId={`${idPrefix}-sex-label`} optional className="md:col-span-3">
        <SelectMenu name="sex" label="Sexo" labelledBy={`${idPrefix}-sex-label`} options={SEX_OPTIONS} value={values.sex} onChange={(value) => set("sex", value)} />
      </Field>
      {saidAddress && <p className="break-words text-xs text-white/55 md:col-span-6">Na conversa, o contato disse sobre o endereço: “{saidAddress}”</p>}
      <div className="md:col-span-2">
        <Field label="CEP" htmlFor={`${idPrefix}-zipCode`} optional>
          <Input {...fieldProps(`${idPrefix}-zipCode`)} name="zipCode" autoComplete="off" inputMode="numeric" placeholder="00000-000"
            value={values.zipCode} onChange={(event) => void changeCep(event.target.value)} />
        </Field>
        <p aria-live="polite" className="mt-1 text-xs text-white/55 empty:hidden">
          {cepStatus === "loading" ? "Buscando o endereço…" : cepStatus === "notfound" ? "CEP não encontrado. Preencha à mão." : ""}
        </p>
      </div>
      {field("street", "Rua", { maxLength: 120 }, true, "md:col-span-4")}
      {field("addressNumber", "Número", { maxLength: 20 }, true, "md:col-span-2")}
      {field("complement", "Complemento", { maxLength: 60 }, true, "md:col-span-4")}
      {field("neighborhood", "Bairro", { maxLength: 80 }, true, "md:col-span-2")}
      {field("city", "Cidade", { maxLength: 80 }, true, "md:col-span-3")}
      {field("state", "UF", { maxLength: 2 }, true, "md:col-span-1")}
    </div>
  );
}
