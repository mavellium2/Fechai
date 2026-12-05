"use client";

import { useId, useState } from "react";
import { Plus } from "lucide-react";
import { FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { SelectMenu } from "@/components/ui/select-menu";
import { Textarea } from "@/components/ui/textarea";
import { useSaveFeedback } from "@/components/ui/toast";
import { EVENT_KINDS, type EventInput, type TimelineItem } from "@/modules/client-profile/timeline";
import { cn } from "@/lib/utils";
import { removeEventAction, saveEventAction } from "./actions";
import { TimelineList } from "./TimelineList";

type Person = { key: string; name: string };

const FILTERS = [{ value: "", label: "Tudo" }, ...EVENT_KINDS.map(({ value, plural }) => ({ value, label: plural })), { value: "conta", label: "Conta" }];

export function TimelinePanel({ tenantId, items, people, today }: { tenantId: string; items: TimelineItem[]; people: Person[]; today: string }) {
  const [filter, setFilter] = useState("");
  const [open, setOpen] = useState<{ item: TimelineItem | null } | null>(null);
  const names = Object.fromEntries(people.map((person) => [person.key, person.name]));
  const shown = filter ? items.filter((item) => item.kind === filter) : items;

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-white">Histórico do cliente</h3>
        <Button type="button" size="sm" variant="soft" aria-haspopup="dialog" onClick={() => setOpen({ item: null })}>
          <Plus size={14} aria-hidden />
          Registrar
        </Button>
      </div>
      <div role="group" aria-label="Filtrar por tipo" className="flex flex-wrap gap-2">
        {FILTERS.map((item) => (
          <button key={item.value} type="button" aria-pressed={filter === item.value} onClick={() => setFilter(item.value)}
            className={cn("cursor-pointer rounded-full border px-3 py-1 text-sm transition-colors", filter === item.value ? "border-iris bg-iris text-paper" : "border-white/15 text-white/70 hover:bg-white/10")}>
            {item.label}
          </button>
        ))}
      </div>
      {shown.length ? (
        <TimelineList items={shown} names={names} actions={(item) => item.automatic ? null : (
          <Button type="button" size="sm" variant="ghost" aria-haspopup="dialog" onClick={() => setOpen({ item })}>Editar</Button>
        )} />
      ) : (
        <p className="rounded-lg border border-white/10 p-4 text-sm text-white/70">Nada deste tipo ainda. Use “Registrar” para anotar reuniões, decisões, campanhas e problemas.</p>
      )}
      {open && <EventModal key={open.item?.id ?? "new"} tenantId={tenantId} item={open.item} people={people} today={today} initialKind={filter} onClose={() => setOpen(null)} />}
    </section>
  );
}

function EventModal({ tenantId, item, people, today, initialKind, onClose }: { tenantId: string; item: TimelineItem | null; people: Person[]; today: string; initialKind: string; onClose: () => void }) {
  const id = useId();
  const feedback = useSaveFeedback({ entity: "registro" });
  const [values, setValues] = useState<EventInput>({
    id: item?.id ?? null,
    kind: (item?.kind ?? (EVENT_KINDS.some((kind) => kind.value === initialKind) ? initialKind : "reuniao")) as EventInput["kind"],
    occurredOn: item?.occurredOn ?? today,
    title: item?.title ?? "",
    details: item?.details ?? "",
    nextSteps: item?.nextSteps ?? "",
    participantKeys: item?.participantKeys ?? [],
    resolved: item?.open === false,
    resolution: item?.resolution ?? "",
  });
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof EventInput>(key: K, value: EventInput[K]) => setValues((current) => ({ ...current, [key]: value }));
  const toggle = (key: string, on: boolean) => set("participantKeys", on ? [...values.participantKeys, key] : values.participantKeys.filter((entry) => entry !== key));

  async function run(task: () => ReturnType<typeof saveEventAction>) {
    setError(null);
    const result = await feedback.run(task);
    if (result.ok) onClose();
    else setError("error" in result && typeof result.error === "string" ? result.error : "Não foi possível salvar.");
  }
  const area = (key: "details" | "nextSteps" | "resolution", label: string, max: number, placeholder: string, hint?: string) => (
    <Field label={label} htmlFor={`${id}-${key}`} hint={hint}>
      <Textarea {...fieldProps(`${id}-${key}`, { hint: Boolean(hint) })} maxLength={max} placeholder={placeholder} value={values[key]} onChange={(e) => set(key, e.target.value)} />
    </Field>
  );

  return (
    <Modal open onClose={onClose} size="wide" title={item ? "Editar registro" : "Registrar no histórico"} description="Interno da Mavellium: o cliente não vê.">
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void run(() => saveEventAction(tenantId, values)); }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Tipo" htmlFor={`${id}-kind-menu`} labelId={`${id}-kind`}>
            <SelectMenu label="Tipo" labelledBy={`${id}-kind`} value={values.kind} options={EVENT_KINDS.map(({ value, label }) => ({ value, label }))} onChange={(next) => set("kind", next as EventInput["kind"])} className="w-full" />
          </Field>
          <Field label="Data" htmlFor={`${id}-date`}>
            <Input {...fieldProps(`${id}-date`)} type="date" min="1900-01-01" max={today} required value={values.occurredOn} onChange={(e) => set("occurredOn", e.target.value)} />
          </Field>
        </div>
        <Field label="Título" htmlFor={`${id}-title`}>
          <Input {...fieldProps(`${id}-title`)} required minLength={3} maxLength={140} autoComplete="off" placeholder="Reunião de resultados do mês" value={values.title} onChange={(e) => set("title", e.target.value)} />
        </Field>
        {area("details", "O que aconteceu", 3000, "Assuntos, decisões, contexto", "Não registre dados de pacientes.")}
        {area("nextSteps", "Próximos passos", 1000, "Quem faz o quê, e até quando")}
        {values.kind === "problema" && (
          <>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-white/85">
              <input type="checkbox" checked={values.resolved} onChange={(e) => set("resolved", e.target.checked)} className="h-4 w-4 accent-iris" />
              Já foi resolvido
            </label>
            {values.resolved && area("resolution", "Como resolveu", 1000, "O que foi feito")}
          </>
        )}
        {people.length > 0 && (
          <fieldset>
            <legend className="mb-2 text-xs text-white/55">Quem da clínica participou</legend>
            <div className="flex max-h-32 flex-wrap gap-x-4 gap-y-2 overflow-y-auto">
              {people.map((person) => (
                <label key={person.key} className="flex cursor-pointer items-center gap-2 text-sm text-white/85">
                  <input type="checkbox" checked={values.participantKeys.includes(person.key)} onChange={(e) => toggle(person.key, e.target.checked)} className="h-4 w-4 accent-iris" />
                  {person.name}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <FormFeedback error={error} />
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/10 pt-4">
          {item && (removing ? (
            <Button type="button" size="sm" variant="destructive" className="mr-auto" disabled={feedback.saving} onClick={() => void run(() => removeEventAction(tenantId, item.id))}>Confirmar exclusão</Button>
          ) : (
            <Button type="button" size="sm" variant="ghost" className="mr-auto text-danger" onClick={() => setRemoving(true)}>Excluir</Button>
          ))}
          <Button type="submit" variant="soft" loading={feedback.saving}>{item ? "Salvar alterações" : "Registrar"}</Button>
        </div>
      </form>
    </Modal>
  );
}
