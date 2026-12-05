"use client";

import { useActionState, useId, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { useActionToast, useSaveFeedback } from "@/components/ui/toast";
import { createUnitAction, setUnitActiveAction, updateUnitAction } from "../equipe/actions";

type Option = { value: string; label: string };

export type UnitRowData = {
  id: string;
  name: string;
  isPrimary: boolean;
  active: boolean;
  agentId: string | null;
  clinicorpBusinessId: string | null;
};

/**
 * Unidades da conta (SEG-07). O número de cada unidade se conecta em
 * Integrações; aqui ficam o nome, o agente que responde pelos números dela e,
 * para quem usa o Clinicorp com várias unidades, o código da unidade lá.
 */
export function UnitsPanel({ units, agents, limitReached, limitText }: {
  units: UnitRowData[];
  agents: Option[];
  limitReached: boolean;
  limitText: string;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-4">
      <ul className="divide-y divide-white/5">
        {units.map((unit) => <UnitRow key={unit.id} unit={unit} agents={agents} />)}
      </ul>
      {limitReached
        ? <p className="text-sm text-white/60">O plano da conta permite {limitText}. Para abrir outra, fale com o suporte para mudar de plano.</p>
        : adding
          ? <UnitForm agents={agents} onDone={() => setAdding(false)} />
          : <Button type="button" variant="outline" size="sm" onClick={() => setAdding(true)}>Nova unidade</Button>}
    </div>
  );
}

function UnitRow({ unit, agents }: { unit: UnitRowData; agents: Option[] }) {
  const save = useSaveFeedback({ entity: "unidade", gender: "f" });
  const [editing, setEditing] = useState(false);
  const agentName = agents.find((agent) => agent.value === unit.agentId)?.label;

  return (
    <li className="space-y-3 py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-white">
            <span className="truncate">{unit.name}</span>
            {unit.isPrimary && <Badge tone="iris">Principal</Badge>}
            {!unit.active && <Badge tone="danger">Desativada</Badge>}
          </p>
          <p className="text-xs text-white/50">
            {agentName ? `Responde: ${agentName}` : "Responde: o agente principal da conta"}
            {unit.clinicorpBusinessId ? ` · Clinicorp: unidade ${unit.clinicorpBusinessId}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!editing && <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(true)}>Editar</Button>}
          {!unit.isPrimary && (
            <Button type="button" size="sm" variant="ghost" loading={save.saving} onClick={() => save.run(() => setUnitActiveAction(unit.id, !unit.active))}>
              {unit.active ? "Desativar" : "Reativar"}
            </Button>
          )}
        </div>
      </div>
      {editing && <UnitForm unit={unit} agents={agents} onDone={() => setEditing(false)} />}
    </li>
  );
}

function UnitForm({ unit, agents, onDone }: { unit?: UnitRowData; agents: Option[]; onDone: () => void }) {
  const [state, formAction, pending] = useActionState(unit ? updateUnitAction : createUnitAction, null);
  useActionToast(state, pending, { entity: "unidade", gender: "f", action: unit ? "update" : "create" });
  const nameId = useId();
  const agentLabelId = useId();
  const businessId = useId();
  const [agentId, setAgentId] = useState(unit?.agentId ?? "");

  return (
    <form action={formAction} className="space-y-3 rounded-lg border border-white/10 p-3">
      {unit && <input type="hidden" name="unitId" value={unit.id} />}
      <Field label="Nome" htmlFor={nameId}>
        <Input {...fieldProps(nameId)} name="name" defaultValue={unit?.name ?? ""} maxLength={80} required />
      </Field>
      <Field label="Agente que responde" htmlFor={`${agentLabelId}-menu`} labelId={agentLabelId} hint="Atende as conversas que chegam nos números desta unidade.">
        <SelectMenu label="Agente que responde" labelledBy={agentLabelId} name="agentId" value={agentId} onChange={setAgentId}
          options={[{ value: "", label: "O agente principal da conta" }, ...agents]} />
      </Field>
      <Field label="Código da unidade no Clinicorp" htmlFor={businessId} optional hint="Só se a clínica tem várias unidades no mesmo Clinicorp. Em branco, vale a da integração.">
        <Input {...fieldProps(businessId, { hint: true })} name="clinicorpBusinessId" defaultValue={unit?.clinicorpBusinessId ?? ""} inputMode="numeric" maxLength={32} />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" variant="soft" loading={pending} loadingLabel="Salvando">{unit ? "Salvar unidade" : "Criar unidade"}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>{state?.ok ? "Fechar" : "Cancelar"}</Button>
      </div>
    </form>
  );
}
