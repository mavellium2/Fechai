"use client";

import { useId, useState } from "react";
import type { ClinicorpReminderRule } from "@/modules/scheduling/clinicorp-reminder-rule";
import { parseReminderTypes, weekdayLabel } from "@/modules/scheduling/config";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { Switch } from "@/components/ui/switch";
import { loadClinicorpReminderProfessionalsAction, loadClinicorpReminderTypesAction } from "./schedule-actions";
import { MetaReminderTemplatePicker } from "./MetaReminderTemplatePicker";

const DEFAULT_RULE: ClinicorpReminderRule = {
  enabled: false,
  weekday: 1,
  sendTime: "10:00",
  categoryMode: "exclude",
  categories: [],
  professionals: [],
  template: "Bom dia, tudo bem? Temos uma consulta marcada para amanhã com {{profissional}} às {{hora}}. Podemos confirmar?",
};

export function ClinicorpReminderSettings({ value, onChange, connected, metaReminders, location, disabled }: {
  value: ClinicorpReminderRule | null;
  onChange: (value: ClinicorpReminderRule | null) => void;
  connected: boolean;
  metaReminders: boolean;
  location: string;
  disabled: boolean;
}) {
  const id = useId();
  const [types, setTypes] = useState<string[]>([]);
  const [professionals, setProfessionals] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadOptions() {
    setLoading(true);
    setError(null);
    try {
      const [types, people] = await Promise.all([loadClinicorpReminderTypesAction(), loadClinicorpReminderProfessionalsAction()]);
      if (types.ok) setTypes(types.names);
      if (people.ok) setProfessionals(people.data);
      if (!types.ok || !people.ok) setError("Não foi possível carregar todos os tipos e profissionais. Confira a conexão com o Clinicorp.");
    } catch {
      setError("Não foi possível consultar o Clinicorp. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  if (!value) return (
    <Button type="button" variant="outline" size="sm" disabled={disabled || !connected} onClick={() => {
      onChange(DEFAULT_RULE);
      void loadOptions();
    }}>Adicionar lembrete por profissional no Clinicorp</Button>
  );

  const update = (patch: Partial<ClinicorpReminderRule>) => onChange({ ...value, ...patch });
  const availableTypes = parseReminderTypes([...value.categories, ...types]).sort((a, b) => a.localeCompare(b, "pt-BR"));
  const availableProfessionals = new Map(value.professionals.map((p) => [p.id, p.label]));
  for (const p of professionals) availableProfessionals.set(p.id, p.name);

  return (
    <fieldset className="space-y-4 rounded-control border border-white/10 p-4" disabled={disabled}>
      <legend className="px-1 text-sm font-medium text-white/85">Lembrete por profissional no Clinicorp</legend>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-white/70">Envia na véspera para consultas que correspondam aos filtros abaixo.</p>
        <Switch checked={value.enabled} label="Ativar lembrete por profissional" onCheckedChange={(enabled) => update({ enabled })} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Dia da consulta" htmlFor={`${id}-weekday-select`} labelId={`${id}-weekday`}>
          <SelectMenu label="Dia da consulta" labelledBy={`${id}-weekday`} value={String(value.weekday)}
            options={Array.from({ length: 7 }, (_, day) => ({ value: String(day), label: weekdayLabel(day) }))}
            onChange={(weekday) => update({ weekday: Number(weekday) })} />
        </Field>
        <Field label="Horário do envio na véspera" htmlFor={`${id}-time`}>
          <Input id={`${id}-time`} type="time" value={value.sendTime} onChange={(event) => update({ sendTime: event.target.value })} />
        </Field>
      </div>
      <Button type="button" variant="outline" size="sm" disabled={!connected} loading={loading} onClick={loadOptions}>
        Carregar tipos e profissionais do Clinicorp
      </Button>
      {error && <p role="status" className="text-sm text-amber/90">{error}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Filtro de tipo" htmlFor={`${id}-mode-select`} labelId={`${id}-mode`}>
          <SelectMenu label="Filtro de tipo" labelledBy={`${id}-mode`} value={value.categoryMode}
            options={[{ value: "include", label: "Somente os tipos escolhidos" }, { value: "exclude", label: "Exceto os tipos escolhidos" }]}
            onChange={(categoryMode) => update({ categoryMode: categoryMode === "include" ? "include" : "exclude" })} />
        </Field>
        <Field label="Tipos de consulta" htmlFor={`${id}-types-select`} labelId={`${id}-types`}>
          <SelectMenu multiple label="Tipos de consulta" labelledBy={`${id}-types`} value={value.categories} onChange={(categories) => update({ categories })}
            disabled={loading || !availableTypes.length} placeholder="Escolha os tipos"
            options={availableTypes.map((type) => ({ value: type, label: type }))} />
        </Field>
      </div>
      <Field label="Profissionais" htmlFor={`${id}-professionals-select`} labelId={`${id}-professionals`}>
        <SelectMenu multiple label="Profissionais" labelledBy={`${id}-professionals`} value={value.professionals.map((p) => p.id)}
          disabled={loading || !availableProfessionals.size} placeholder="Escolha os profissionais"
          options={Array.from(availableProfessionals, ([value, label]) => ({ value, label }))}
          onChange={(selected) => update({ professionals: selected.map((id) => ({
            id, label: value.professionals.find((p) => p.id === id)?.label ?? availableProfessionals.get(id) ?? "",
          })) })} />
      </Field>
      {value.professionals.map((person) => (
        <Field key={person.id} label={`Nome na mensagem para ${availableProfessionals.get(person.id) ?? person.label}`} htmlFor={`${id}-${person.id}`}>
          <Input id={`${id}-${person.id}`} maxLength={100} value={person.label} placeholder="Ex.: Dra. Ana"
            onChange={(event) => update({ professionals: value.professionals.map((p) => p.id === person.id ? { ...p, label: event.target.value } : p) })} />
        </Field>
      ))}
      <Field label="Mensagem de texto" htmlFor={`${id}-text`} hint="Use {{profissional}} e {{hora}} onde devem entrar o nome e o horário da consulta.">
        <textarea id={`${id}-text`} rows={4} maxLength={500} value={value.template}
          className="w-full rounded-control border border-white/15 bg-black/20 px-3 py-2 text-sm text-white/85"
          onChange={(event) => update({ template: event.target.value })} />
      </Field>
      {metaReminders && <MetaReminderTemplatePicker value={value.metaTemplate ?? null} location={location}
        professionalExample={value.professionals[0]?.label || "Dra. Ana"} disabled={disabled}
        onChange={(metaTemplate) => update({ metaTemplate: metaTemplate ?? undefined })} />}
      <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>Remover regra</Button>
    </fieldset>
  );
}
