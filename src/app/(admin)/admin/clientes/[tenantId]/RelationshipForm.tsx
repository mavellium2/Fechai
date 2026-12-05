"use client";

import { useId, useState } from "react";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { Textarea } from "@/components/ui/textarea";
import { WEEKDAYS, type Weekday } from "@/modules/client-profile/fields";
import { CHANNELS, RELATIONSHIP_LABELS, SENTIMENTS, STYLES, TRAINING, USAGE, type Relationship, type RelationshipField, type RelationshipInput } from "@/modules/client-profile/relationship";
import { saveRelationshipAction } from "./actions";
import { SectionForm, type HistoryEntry } from "./SectionForm";

type TextField = Exclude<RelationshipField, "clinicDays">;

export function RelationshipForm({ tenantId, person, initial, history }: {
  tenantId: string;
  person: { id: string | null; userId: string | null };
  initial: Relationship;
  history: HistoryEntry[];
}) {
  const id = useId();
  const [values, setValues] = useState<RelationshipInput>({
    channel: "", bestTime: "", style: "", sentiment: "", values: "", decides: "", notes: "", joinedOn: "", specialty: "",
    training: "", usage: "", instagram: "", linkedin: "", interests: "", lastContactOn: "", lastContactSubject: "",
    ...initial,
    clinicDays: initial.clinicDays ?? [],
  });
  const set = <K extends keyof RelationshipInput>(key: K, value: RelationshipInput[K]) => setValues((current) => ({ ...current, [key]: value }));

  const menu = (key: "channel" | "style" | "sentiment" | "training" | "usage", options: readonly { value: string; label: string }[]) => (
    <Field label={RELATIONSHIP_LABELS[key]} htmlFor={`${id}-${key}-menu`} labelId={`${id}-${key}`}>
      <SelectMenu label={RELATIONSHIP_LABELS[key]} labelledBy={`${id}-${key}`} value={values[key]}
        options={[{ value: "", label: "Não informado" }, ...options]} onChange={(next) => set(key, next)} className="w-full" />
    </Field>
  );
  const input = (key: TextField, max: number, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field label={RELATIONSHIP_LABELS[key]} htmlFor={`${id}-${key}`}>
      <Input {...fieldProps(`${id}-${key}`)} maxLength={max} autoComplete="off" value={values[key]} onChange={(e) => set(key, e.target.value)} {...props} />
    </Field>
  );
  const date = (key: "joinedOn" | "lastContactOn") => input(key, 10, { type: "date", min: "1900-01-01" });
  const area = (key: "values" | "decides" | "notes" | "interests", max: number, placeholder: string, hint?: string) => (
    <Field label={RELATIONSHIP_LABELS[key]} htmlFor={`${id}-${key}`} hint={hint}>
      <Textarea {...fieldProps(`${id}-${key}`, { hint: Boolean(hint) })} maxLength={max} placeholder={placeholder} value={values[key]} onChange={(e) => set(key, e.target.value)} />
    </Field>
  );
  const toggleDay = (day: Weekday, on: boolean) => set("clinicDays", on ? [...values.clinicDays, day] : values.clinicDays.filter((item) => item !== day));

  return (
    <SectionForm title="Relacionamento" values={values} history={history} save={() => saveRelationshipAction(tenantId, person, values)}>
      <Group title="Como abordar">
        <div className="grid gap-4 sm:grid-cols-2">
          {menu("channel", CHANNELS)}
          {input("bestTime", 80, { placeholder: "Depois das 18h" })}
          {menu("style", STYLES)}
          {menu("sentiment", SENTIMENTS)}
        </div>
        {area("values", 300, "Agenda cheia, retorno financeiro, menos trabalho para a recepção")}
        {area("decides", 300, "Decide junto com o sócio, mas dá a palavra final")}
        {area("notes", 1000, "Gosta de números, prefere mensagem a ligação",
          "Escreva como se a pessoa pudesse ler. Não registre saúde, religião nem opinião política.")}
      </Group>
      <Group title="Na clínica">
        <div className="grid gap-4 sm:grid-cols-2">
          {date("joinedOn")}
          {input("specialty", 80, { placeholder: "Implante" })}
          {menu("training", TRAINING)}
          {menu("usage", USAGE)}
        </div>
        <fieldset>
          <legend className="mb-2 text-xs text-white/55">{RELATIONSHIP_LABELS.clinicDays}</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {WEEKDAYS.map((day) => (
              <label key={day.value} className="flex cursor-pointer items-center gap-2 text-sm text-white/85">
                <input type="checkbox" checked={values.clinicDays.includes(day.value)} onChange={(e) => toggleDay(day.value, e.target.checked)} className="h-4 w-4 accent-iris" />
                {day.label}
              </label>
            ))}
          </div>
        </fieldset>
      </Group>
      <Group title="Para conhecer">
        <div className="grid gap-4 sm:grid-cols-2">
          {input("instagram", 200, { placeholder: "@usuario ou link" })}
          {input("linkedin", 200, { placeholder: "usuário ou link" })}
        </div>
        {area("interests", 300, "Time, hobby, assunto que puxa conversa")}
      </Group>
      <Group title="Nosso último contato">
        <div className="grid gap-4 sm:grid-cols-2">
          {date("lastContactOn")}
          {input("lastContactSubject", 200, { placeholder: "Revisão do relatório do mês" })}
        </div>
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
