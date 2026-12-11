"use client";

import { useActionState, useId, useState } from "react";
import { FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { useActionToast, useSaveFeedback } from "@/components/ui/toast";
import { calendarDateLabel } from "@/lib/calendar-date";
import { dateLabel, displayName, formatBRL } from "@/lib/format";
import { SEXES } from "@/modules/client-profile/people";
import { PATIENT_RELATIONS, type PatientCard } from "@/modules/contacts/patients";
import { savePatient, savePatientMark } from "./patient-actions";
import { EditDialog } from "./EditDialog";
import { Facts } from "./parts";

/** O cadastro de cada pessoa do número, um aberto por vez. */
export function Patients({ leadId, patients, canAttend }: { leadId: string; patients: PatientCard[]; canAttend: boolean }) {
  if (!patients.length) return <p className="text-sm text-white/60">Nenhum paciente neste número ainda.</p>;
  return (
    <div className="divide-y divide-white/10">
      {patients.map((patient) => (
        <details key={patient.key} name="paciente" open={patients.length === 1}>
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 py-2">
            <span className="min-w-0 break-words text-sm font-medium text-white">{displayName(patient.name)}</span>
            <span className="shrink-0 text-xs text-white/55">{patient.visits} consulta{patient.visits === 1 ? "" : "s"}</span>
          </summary>
          <div className="space-y-4 pb-4">
            {patient.sameCpfAs && <p className="text-sm text-danger">Mesmo CPF de {displayName(patient.sameCpfAs)}: cadastro repetido.</p>}
            <Facts rows={[
              ["Nascimento", patient.birthDate ? calendarDateLabel(patient.birthDate) : "Não informado"],
              ["CPF", patient.cpfMasked ?? "Não informado"],
              ["E-mail", patient.email ?? "Não informado"],
              ["Consultas", patient.visits ? `${patient.visits} · desde ${dateLabel(patient.firstVisitAt!)}` : "Nenhuma"],
              ["Faltas", String(patient.misses)],
              ["Valor aprovado", formatBRL(patient.approvedCents)],
              ["Dentistas", patient.professionals.join(", ") || "Não informado"],
              ...(patient.howDidMeet || patient.referredBy
                ? [["O que disse no Clinicorp", [patient.howDidMeet, patient.referredBy].filter(Boolean).join(" · ")] as [string, string]] : []),
            ]} />
            {patient.procedures.length > 0 && (
              <div>
                <p className="text-xs text-white/55">Procedimentos aprovados</p>
                <ul className="mt-1 space-y-1 text-sm text-white">
                  {patient.procedures.map((item, index) => (
                    <li key={index} className="flex flex-wrap justify-between gap-2">
                      <span className="min-w-0 break-words">{item.name}{item.tooth && ` · dente ${item.tooth}`}</span>
                      <span className="text-xs text-white/55">{item.executed ? "feito" : "a fazer"}{item.valueCents !== null && ` · ${formatBRL(item.valueCents)}`}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {!patient.id ? <p className="text-xs text-white/55">Só aparece pelo nome nas consultas; o cadastro ainda não foi lido.</p>
              : canAttend && (
                <div className="flex flex-wrap items-center gap-3">
                  <Mark key={`s:${patient.sex}`} id={patient.id} field="sex" label="Sexo" value={patient.sex ?? ""} options={SEXES} />
                  <Mark key={`r:${patient.relation}`} id={patient.id} field="relation" label="Vínculo" value={patient.relation ?? ""} options={PATIENT_RELATIONS} />
                  {patient.source === "fechai" && (
                    <EditDialog label="Editar cadastro" title="Editar paciente"><PatientForm leadId={leadId} patient={patient} /></EditDialog>
                  )}
                </div>
              )}
          </div>
        </details>
      ))}
    </div>
  );
}

function Mark({ id, field, label, value, options }: { id: string; field: "sex" | "relation"; label: string; value: string; options: readonly { value: string; label: string }[] }) {
  const save = useSaveFeedback({ entity: "paciente", action: "update" });
  const [chosen, setChosen] = useState(value);
  return (
    <SelectMenu accent="signal" size="sm" label={label} value={chosen}
      onChange={async (next) => { setChosen(next); await save.run(() => savePatientMark(id, field, next)); }}
      options={[{ value: "", label: `${label}: não informado` }, ...options.map((item) => ({ value: item.value, label: item.label }))]} />
  );
}

export function PatientForm({ leadId, patient }: { leadId: string; patient?: PatientCard }) {
  const id = useId();
  const [state, submit, pending] = useActionState(savePatient, null);
  const [sex, setSex] = useState(patient?.sex ?? "");
  const [relation, setRelation] = useState(patient?.relation ?? "");
  useActionToast(state, pending, { entity: "paciente", action: patient ? "update" : "create" });

  return (
    <form action={submit} className="space-y-4">
      <input type="hidden" name="leadId" value={leadId} />
      <input type="hidden" name="patientId" value={patient?.id ?? ""} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nome" htmlFor={`${id}-name`}><Input id={`${id}-name`} name="name" required maxLength={120} defaultValue={patient?.name} /></Field>
        <Field label="Nascimento" htmlFor={`${id}-birth`}><Input id={`${id}-birth`} name="birthDate" type="date" defaultValue={patient?.birthDate ?? ""} /></Field>
        <Field label={patient?.cpfMasked ? `CPF (${patient.cpfMasked}; preencha para trocar)` : "CPF"} htmlFor={`${id}-cpf`}>
          <Input id={`${id}-cpf`} name="cpf" inputMode="numeric" maxLength={14} autoComplete="off" />
        </Field>
        <Field label="E-mail" htmlFor={`${id}-email`}><Input id={`${id}-email`} name="email" type="email" maxLength={120} defaultValue={patient?.email ?? ""} /></Field>
        <Field label="Sexo" htmlFor={`${id}-sex`} labelId={`${id}-sex-label`}>
          <SelectMenu name="sex" accent="signal" label="Sexo" labelledBy={`${id}-sex-label`} value={sex} onChange={setSex}
            options={[{ value: "", label: "Não informado" }, ...SEXES.map((item) => ({ value: item.value, label: item.label }))]} />
        </Field>
        <Field label="Vínculo" htmlFor={`${id}-rel`} labelId={`${id}-rel-label`}>
          <SelectMenu name="relation" accent="signal" label="Vínculo" labelledBy={`${id}-rel-label`} value={relation} onChange={setRelation}
            options={[{ value: "", label: "Não informado" }, ...PATIENT_RELATIONS]} />
        </Field>
      </div>
      <FormFeedback error={state?.ok === false ? state.error : undefined} info={state?.ok ? state.info : undefined} />
      <div className="flex justify-end"><Button type="submit" variant="cta" className="text-ink" loading={pending}>Salvar paciente</Button></div>
    </form>
  );
}
