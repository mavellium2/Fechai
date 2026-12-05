"use client";

import { useId, useState } from "react";
import { Plus } from "lucide-react";
import { FormFeedback } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { useSaveFeedback } from "@/components/ui/toast";
import { calendarDateLabel } from "@/lib/calendar-date";
import { formatBRL } from "@/lib/format";
import { removePriceAction, savePriceAction } from "./actions";

export type PriceRow = { id: string; priceCents: number; startsOn: string; note: string | null; createdByLabel: string | null };

type Props = {
  tenantId: string; rows: PriceRow[]; today: string;
  /** Registro em vigor; null = ainda vale o valor de antes deles. */
  currentStartsOn: string | null;
  before: { priceCents: number; label: string };
};

/** Quanto o cliente paga e a partir de quando. Do mais novo para o mais antigo. */
export function PriceTimeline({ tenantId, rows, today, currentStartsOn, before }: Props) {
  const [open, setOpen] = useState<{ row: PriceRow | null } | null>(null);

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-white">Valor cobrado</h3>
          <p className="mt-1 text-sm text-white/55">Registro para a ficha e os relatórios: não emite cobrança.</p>
        </div>
        <Button type="button" size="sm" variant="soft" aria-haspopup="dialog" onClick={() => setOpen({ row: null })}><Plus size={14} aria-hidden />Registrar valor</Button>
      </div>
      <ol className="divide-y divide-white/10 rounded-control border border-white/10">
        {rows.map((row) => {
          const state = row.startsOn > today ? "Agendado" : row.startsOn === currentStartsOn ? "Em vigor" : "Anterior";
          return (
            <li key={row.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-3">
              <span className="font-display w-28 text-base font-semibold tabular-nums text-white">{formatBRL(row.priceCents)}</span>
              <span className="min-w-0 flex-1 text-sm text-white/85">
                a partir de {calendarDateLabel(row.startsOn)}
                {row.note && <span className="block break-words text-xs text-white/55">{row.note}</span>}
              </span>
              <Badge tone={state === "Em vigor" ? "success" : state === "Agendado" ? "signal" : "neutral"}>{state}</Badge>
              <Button type="button" size="sm" variant="ghost" aria-haspopup="dialog" aria-label={`Editar o valor de ${calendarDateLabel(row.startsOn)}`} onClick={() => setOpen({ row })}>Editar</Button>
            </li>
          );
        })}
        <li className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-3">
          <span className="font-display w-28 text-base font-semibold tabular-nums text-white/70">{formatBRL(before.priceCents)}</span>
          <span className="min-w-0 flex-1 text-sm text-white/60">{before.label}{rows.length ? ", antes dos registros acima" : ""}</span>
          {!currentStartsOn && <Badge tone="success">Em vigor</Badge>}
        </li>
      </ol>
      {open && <PriceModal key={open.row?.id ?? "new"} tenantId={tenantId} row={open.row} today={today} onClose={() => setOpen(null)} />}
    </section>
  );
}

function PriceModal({ tenantId, row, today, onClose }: { tenantId: string; row: PriceRow | null; today: string; onClose: () => void }) {
  const id = useId();
  const feedback = useSaveFeedback({ entity: "valor" });
  const [cents, setCents] = useState(row ? String(row.priceCents) : "");
  const [startsOn, setStartsOn] = useState(row?.startsOn ?? today);
  const [note, setNote] = useState(row?.note ?? "");
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(task: () => ReturnType<typeof savePriceAction>) {
    setError(null);
    const result = await feedback.run(task);
    if (result.ok) onClose();
    else setError("error" in result && typeof result.error === "string" ? result.error : "Não foi possível salvar.");
  }

  return (
    <Modal open onClose={onClose} title={row ? "Editar valor" : "Registrar valor"} description="Um reajuste futuro entra em vigor sozinho na data.">
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void run(() => savePriceAction(tenantId, { priceCents: cents === "" ? -1 : Number(cents), startsOn, note }, row?.id ?? null)); }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Valor por mês" htmlFor={`${id}-price`}>
            <Input {...fieldProps(`${id}-price`)} inputMode="numeric" required autoComplete="off" placeholder="R$ 0,00" value={cents === "" ? "" : formatBRL(Number(cents))}
              onChange={(event) => { const digits = event.target.value.replace(/\D/g, "").slice(0, 9); setCents(digits === "" ? "" : String(Number(digits))); }} />
          </Field>
          <Field label="A partir de" htmlFor={`${id}-start`}>
            <Input {...fieldProps(`${id}-start`)} type="date" required value={startsOn} onChange={(event) => setStartsOn(event.target.value)} />
          </Field>
        </div>
        <Field label="Observação" htmlFor={`${id}-note`}>
          <Input {...fieldProps(`${id}-note`)} maxLength={200} autoComplete="off" placeholder="Ex.: valor de entrada combinado com os donos" value={note} onChange={(event) => setNote(event.target.value)} />
        </Field>
        <FormFeedback error={error} />
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/10 pt-4">
          {row && (removing
            ? <Button type="button" size="sm" variant="destructive" className="mr-auto" disabled={feedback.saving} onClick={() => void run(() => removePriceAction(tenantId, row.id))}>Confirmar exclusão</Button>
            : <Button type="button" size="sm" variant="ghost" className="mr-auto text-danger" onClick={() => setRemoving(true)}>Excluir</Button>)}
          <Button type="submit" variant="soft" loading={feedback.saving}>{row ? "Salvar alterações" : "Registrar"}</Button>
        </div>
      </form>
    </Modal>
  );
}
