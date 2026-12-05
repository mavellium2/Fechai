"use client";

import { useId, useState } from "react";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { SERVICE_MODELS, WEEKDAYS, type DayHours, type OpeningHours, type Weekday } from "@/modules/client-profile/fields";
import { NICHE_OPTIONS, nicheOf } from "@/modules/client-profile/niches";
import { saveBusinessAction } from "./actions";
import { SectionForm, type HistoryEntry } from "./SectionForm";

export type BusinessValues = {
  niche: string;
  nicheOther: string;
  specialties: string[];
  serviceModel: string;
  unitCount: string;
  professionalCount: string;
  attendantCount: string;
  openingHours: OpeningHours;
};

const DAY_STATES = [
  { value: "", label: "Não informado" },
  { value: "open", label: "Aberto" },
  { value: "closed", label: "Fechado" },
];

export function BusinessForm({ tenantId, initial, history }: { tenantId: string; initial: BusinessValues; history: HistoryEntry[] }) {
  const id = useId();
  const [values, setValues] = useState(initial);
  const set = <K extends keyof BusinessValues>(key: K, value: BusinessValues[K]) => setValues((current) => ({ ...current, [key]: value }));
  const niche = nicheOf(values.niche);

  const menu = (key: "niche" | "serviceModel", label: string, options: { value: string; label: string }[]) => (
    <Field label={label} htmlFor={`${id}-${key}-menu`} labelId={`${id}-${key}`}>
      <SelectMenu label={label} labelledBy={`${id}-${key}`} value={values[key]}
        // Sem esta opção o menu vazio mostraria a primeira da lista como se estivesse escolhida.
        options={[{ value: "", label: "Não informado" }, ...options]}
        // Especialidades são do nicho: trocou, a escolha anterior não vale.
        onChange={(next) => setValues((current) => ({ ...current, [key]: next, ...(key === "niche" && { specialties: [] }) }))} className="w-full" />
    </Field>
  );
  const number = (key: "unitCount" | "professionalCount" | "attendantCount", label: string) => (
    <Field label={label} htmlFor={`${id}-${key}`}>
      <Input {...fieldProps(`${id}-${key}`)} inputMode="numeric" maxLength={5} value={values[key]}
        onChange={(event) => set(key, event.target.value.replace(/\D/g, ""))} />
    </Field>
  );

  function setDay(key: Weekday, next: DayHours | null) {
    setValues((current) => {
      const openingHours = { ...current.openingHours };
      if (next) openingHours[key] = next;
      else delete openingHours[key];
      return { ...current, openingHours };
    });
  }

  return (
    <SectionForm title="Estrutura" values={values} history={history} save={() => saveBusinessAction(tenantId, values as Parameters<typeof saveBusinessAction>[1])}>
      <div className="grid gap-4 sm:grid-cols-3">
        {menu("niche", "Nicho", NICHE_OPTIONS)}
        {values.niche === "outro" && (
          <Field label="Qual nicho" htmlFor={`${id}-other`}>
            <Input {...fieldProps(`${id}-other`)} maxLength={80} value={values.nicheOther} onChange={(event) => set("nicheOther", event.target.value)} />
          </Field>
        )}
        {niche && niche.specialties.length > 0 && (
          <Field label="Especialidades" htmlFor={`${id}-specialties-menu`} labelId={`${id}-specialties`}>
            <SelectMenu multiple label="Especialidades" labelledBy={`${id}-specialties`} placeholder="Escolha" value={values.specialties}
              options={[...niche.specialties]} onChange={(next) => set("specialties", next)} className="w-full" />
          </Field>
        )}
        {niche?.usesServiceModel && menu("serviceModel", "Modelo de atendimento", [...SERVICE_MODELS])}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {number("unitCount", "Unidades")}
        {number("professionalCount", niche?.professionalLabel ?? "Profissionais")}
        {number("attendantCount", "Pessoas no atendimento")}
      </div>
      <fieldset>
        <legend className="text-sm font-medium text-white/85">Horário de funcionamento</legend>
        <ul className="mt-2 grid gap-x-8 gap-y-2 xl:grid-cols-2">
          {WEEKDAYS.map(({ value: key, label }) => {
            const day = values.openingHours[key];
            const state = !day ? "" : day.closed ? "closed" : "open";
            return (
              <li key={key} className="flex min-h-10 flex-wrap items-center gap-3">
                <span className="w-20 text-sm text-white/70">{label}</span>
                <SelectMenu label={`${label}: situação`} value={state} options={DAY_STATES} className="w-40"
                  onChange={(next) => setDay(key, !next ? null : next === "closed" ? { closed: true, open: null, close: null } : { closed: false, open: "08:00", close: "18:00" })} />
                {day && !day.closed && (
                  <span className="flex items-center gap-2">
                    <Input type="time" aria-label={`${label}: abre às`} className="w-28" value={day.open ?? ""} onChange={(event) => setDay(key, { ...day, open: event.target.value || null })} />
                    <span className="text-sm text-white/50">às</span>
                    <Input type="time" aria-label={`${label}: fecha às`} className="w-28" value={day.close ?? ""} onChange={(event) => setDay(key, { ...day, close: event.target.value || null })} />
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </fieldset>
    </SectionForm>
  );
}
