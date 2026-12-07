"use client";

import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import type { TenantAuditFilters } from "@/modules/audit/tenant-history";

type Option = { id: string; name: string };

export function HistoryFilters({ filters, actors, events, units }: {
  filters: TenantAuditFilters;
  actors: Option[];
  events: Option[];
  units: Option[];
}) {
  const [person, setPerson] = useState(filters.pessoa ?? "");
  const [event, setEvent] = useState(filters.evento ?? "");
  const [unit, setUnit] = useState(filters.unidade ?? "");
  const options = (values: Option[]) => [
    { value: "", label: "Todos" },
    ...values.map(({ id, name }) => ({ value: id, label: name })),
  ];

  return (
    <form action="/configuracoes/historico" className="mb-5 space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Field label="Pessoa" htmlFor="historico-pessoa" labelId="historico-pessoa-label">
          <SelectMenu name="pessoa" label="Pessoa" labelledBy="historico-pessoa-label" options={options(actors)} value={person} onChange={setPerson} />
        </Field>
        <Field label="Evento" htmlFor="historico-evento" labelId="historico-evento-label">
          <SelectMenu name="evento" label="Evento" labelledBy="historico-evento-label" options={options(events)} value={event} onChange={setEvent} />
        </Field>
        <Field label="Unidade" htmlFor="historico-unidade" labelId="historico-unidade-label">
          <SelectMenu name="unidade" label="Unidade" labelledBy="historico-unidade-label" options={options(units)} value={unit} onChange={setUnit} />
        </Field>
        <Field label="De" htmlFor="historico-de">
          <Input type="date" id="historico-de" name="de" defaultValue={filters.de} />
        </Field>
        <Field label="Até" htmlFor="historico-ate">
          <Input type="date" id="historico-ate" name="ate" defaultValue={filters.ate} />
        </Field>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="action" size="sm">Filtrar</Button>
        <ButtonLink href="/configuracoes/historico" variant="ghost" size="sm">Limpar filtros</ButtonLink>
      </div>
    </form>
  );
}
