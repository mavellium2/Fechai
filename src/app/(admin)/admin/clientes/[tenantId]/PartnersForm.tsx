"use client";

import { useId, useState } from "react";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { Textarea } from "@/components/ui/textarea";
import { formatBRL } from "@/lib/format";
import { CONTEXT_LABELS, MANAGEMENT_SYSTEMS, ORIGINS, PARTNER_FIELDS, type ClientContext, type PartnersInput } from "@/modules/client-profile/context";
import { savePartnersAction } from "./actions";
import { SectionForm, type HistoryEntry } from "./SectionForm";

export function PartnersForm({ tenantId, initial, history }: { tenantId: string; initial: ClientContext; history: HistoryEntry[] }) {
  const id = useId();
  const [values, setValues] = useState(() => Object.fromEntries(PARTNER_FIELDS.map((field) => [field, initial[field] ?? ""])) as PartnersInput);
  const set = (key: keyof PartnersInput, value: string) => setValues((current) => ({ ...current, [key]: value }));

  const input = (key: keyof PartnersInput, max: number, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field label={CONTEXT_LABELS[key]} htmlFor={`${id}-${key}`}>
      <Input {...fieldProps(`${id}-${key}`)} maxLength={max} autoComplete="off" value={values[key]} onChange={(e) => set(key, e.target.value)} {...props} />
    </Field>
  );
  const menu = (key: "managementSystem" | "origin", options: readonly { value: string; label: string }[]) => (
    <Field label={CONTEXT_LABELS[key]} htmlFor={`${id}-${key}-menu`} labelId={`${id}-${key}`}>
      <SelectMenu label={CONTEXT_LABELS[key]} labelledBy={`${id}-${key}`} value={values[key]}
        options={[{ value: "", label: "Não informado" }, ...options]} onChange={(next) => set(key, next)} className="w-full" />
    </Field>
  );
  const area = (key: "goals" | "difficulties" | "results", max: number, placeholder: string) => (
    <Field label={CONTEXT_LABELS[key]} htmlFor={`${id}-${key}`}>
      <Textarea {...fieldProps(`${id}-${key}`)} maxLength={max} placeholder={placeholder} value={values[key]} onChange={(e) => set(key, e.target.value)} />
    </Field>
  );

  return (
    <SectionForm title="Parceiros e momento" values={values} history={history} save={() => savePartnersAction(tenantId, values)}>
      <Group title="Quem cuida do marketing">
        <div className="grid gap-4 sm:grid-cols-2">
          {input("marketingCompany", 120, { placeholder: "Nome da agência, ou “não tem”" })}
          {input("marketingContact", 120, { placeholder: "Nome e telefone" })}
          {input("trafficCompany", 120, { placeholder: "Nome da empresa, ou “não faz”" })}
          {input("trafficContact", 120, { placeholder: "Nome e telefone" })}
          {input("adBudget", 20, {
            inputMode: "numeric", placeholder: "R$ 0,00",
            value: values.adBudget ? formatBRL(Number(values.adBudget)) : "",
            onChange: (e) => set("adBudget", e.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 10)),
          })}
        </div>
      </Group>
      <Group title="Como é com a Mavellium">
        <div className="grid gap-4 sm:grid-cols-2">
          {input("startedOn", 10, { type: "date", min: "1900-01-01" })}
          {menu("origin", ORIGINS)}
          {menu("managementSystem", MANAGEMENT_SYSTEMS)}
          {values.managementSystem === "outro" && input("managementSystemOther", 80)}
        </div>
      </Group>
      <Group title="Momento">
        {area("goals", 600, "O que a clínica quer alcançar")}
        {area("difficulties", 1000, "O que está travando, reclamações, riscos")}
        {area("results", 1000, "O que já melhorou, na visão deles")}
      </Group>
    </SectionForm>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-4 border-b border-white/10 pb-5">
      <h3 className="text-sm font-semibold text-white">{title}</h3>
      {children}
    </div>
  );
}
