"use client";

import { useId, useState } from "react";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { Textarea } from "@/components/ui/textarea";
import { formatBRL } from "@/lib/format";
import type { ClientContext } from "@/modules/client-profile/context";
import { INSIGHTS, insightFields, type InsightField, type InsightKey } from "@/modules/client-profile/insights";
import { saveInsightsAction } from "./actions";
import { SectionForm, type HistoryEntry } from "./SectionForm";

/** Formulário das seções descritas em `modules/client-profile/insights.ts`. */
export function InsightForm({ tenantId, section, initial, history }: { tenantId: string; section: InsightKey; initial: ClientContext; history: HistoryEntry[] }) {
  const id = useId();
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(insightFields(section).map((field) => [field.key, initial[field.key] ?? ""])));
  const set = (key: string, value: string) => setValues((current) => ({ ...current, [key]: value }));

  function control(field: InsightField) {
    const { key, label, kind, options, placeholder } = field;
    const value = values[key];
    if (kind === "choice" || kind === "multi") {
      return (
        <Field key={key} label={label} htmlFor={`${id}-${key}-menu`} labelId={`${id}-${key}`}>
          {kind === "multi" ? (
            <SelectMenu multiple label={label} labelledBy={`${id}-${key}`} placeholder="Não informado" options={options!} className="w-full"
              value={value ? value.split(",") : []}
              // Marcar "nenhum" limpa o resto; marcar outra opção tira o "nenhum". (O menu devolve na ordem das opções.)
              onChange={(next) => set(key, (next.includes("nenhum") && !value.split(",").includes("nenhum") ? ["nenhum"] : next.filter((item) => item !== "nenhum")).join(","))} />
          ) : (
            <SelectMenu label={label} labelledBy={`${id}-${key}`} value={value} className="w-full"
              options={[{ value: "", label: "Não informado" }, ...options!]} onChange={(next) => set(key, next)} />
          )}
        </Field>
      );
    }
    const wide = kind === "area" ? "sm:col-span-2" : undefined;
    const digits = (typed: string, max: number) => typed.replace(/\D/g, "").slice(0, max);
    return (
      <Field key={key} label={label} htmlFor={`${id}-${key}`} className={wide}>
        {kind === "area" ? (
          <Textarea {...fieldProps(`${id}-${key}`)} maxLength={1000} placeholder={placeholder} value={value} onChange={(e) => set(key, e.target.value)} />
        ) : (
          <Input {...fieldProps(`${id}-${key}`)} autoComplete="off" placeholder={kind === "money" ? "R$ 0,00" : placeholder}
            type={kind === "date" ? "date" : "text"} min={kind === "date" ? "1900-01-01" : undefined}
            inputMode={kind === "money" || kind === "number" ? "numeric" : kind === "percent" ? "decimal" : undefined}
            maxLength={kind === "link" ? 500 : 160}
            value={kind === "money" && value ? formatBRL(Number(value)) : value}
            onChange={(e) => set(key,
              kind === "money" ? digits(e.target.value, 12).replace(/^0+/, "").slice(0, 10)
                : kind === "number" ? digits(e.target.value, 5)
                  : kind === "percent" ? e.target.value.replace(/[^\d,.]/g, "").slice(0, 5)
                    : e.target.value)} />
        )}
      </Field>
    );
  }

  return (
    <SectionForm title={INSIGHTS[section].title} values={values} history={history} save={() => saveInsightsAction(tenantId, section, values)}>
      {INSIGHTS[section].groups.map((group) => (
        <div key={group.title} className="space-y-4 border-b border-white/10 pb-5">
          <h3 className="text-sm font-semibold text-white">{group.title}</h3>
          <div className="grid items-start gap-4 sm:grid-cols-2">{group.fields.map(control)}</div>
        </div>
      ))}
    </SectionForm>
  );
}
