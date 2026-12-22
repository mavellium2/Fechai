"use client";

import { useActionState, useEffect, useId, useState } from "react";
import { FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { SelectMenu } from "@/components/ui/select-menu";
import { Textarea } from "@/components/ui/textarea";
import { useActionToast } from "@/components/ui/toast";
import type { ActionResult } from "@/components/ui/toast/types";
import { formatBRL } from "@/lib/format";
import type { FunnelCard } from "@/modules/opportunities/board";
import { LOSS_REASON_OPTIONS, OPPORTUNITY_NOTE_MAX, OPPORTUNITY_TITLE_MAX } from "@/modules/opportunities/labels";
import { addOpportunity, editOpportunity, moveFunnelCard, type FunnelMoveResult } from "./funnel-actions";

type Stage = { id: string; name: string; outcome: "open" | "won" | "lost" };
/** O mínimo para agir sobre uma oportunidade, no quadro ou na ficha do contato. */
export type OpportunityRef = Pick<FunnelCard, "id" | "stageId" | "leadId" | "name" | "title" | "interest" | "valueCents">;
export type FunnelMoved<T extends OpportunityRef = FunnelCard> = NonNullable<FunnelMoveResult["moved"]> & { card: T; from: string; to: string };

function Actions({ close, pending, disabled, label }: { close: () => void; pending: boolean; disabled?: boolean; label: string }) {
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Button type="button" variant="action" onClick={close} disabled={pending}>Cancelar</Button>
      <Button type="submit" variant="cta" className="text-ink" loading={pending} disabled={disabled}>{label}</Button>
    </div>
  );
}

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

/** Mover uma oportunidade; parar pede motivo e a data do próximo contato. */
export function MoveDialog<T extends OpportunityRef>({ card, to: initial, stages, close, onMoved }: {
  card: T; to?: string; stages: Stage[]; close: () => void; onMoved: (moved: FunnelMoved<T>) => void;
}) {
  const id = useId();
  const [to, setTo] = useState(initial ?? "");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState("");
  const [state, submit, pending] = useActionState(async (previous: ActionResult | null, data: FormData) => {
    const result = await moveFunnelCard(previous, data);
    if (result.ok) {
      if (result.moved) onMoved({ ...result.moved, card, from: card.stageId, to: String(data.get("stageId")) });
      close();
    }
    return result;
  }, null);
  useActionToast(state, pending, { entity: "lead", action: "update" });
  const paused = stages.find((stage) => stage.id === to)?.outcome === "lost";
  const ready = Boolean(to) && (!paused || Boolean(reason && date));

  return (
    <Modal open onClose={() => { if (!pending) close(); }} title={`Mover ${card.name}`} description={card.title}>
      <form action={submit} className="space-y-4">
        <input type="hidden" name="opportunityId" value={card.id} />
        <input type="hidden" name="fromStageId" value={card.stageId} />
        <SelectMenu name="stageId" accent="signal" label="Etapa de destino" value={to} onChange={setTo} disabled={pending}
          options={[{ value: "", label: "Escolha a etapa de destino" },
            ...stages.filter((stage) => stage.id !== card.stageId).map(({ id: value, name: label }) => ({ value, label }))]} />
        {paused && (
          <>
            <Field label="Motivo" htmlFor={`${id}-reason`} labelId={`${id}-reason-label`}>
              <SelectMenu name="lossReason" accent="signal" label="Motivo" labelledBy={`${id}-reason-label`} value={reason} onChange={setReason}
                disabled={pending} options={[{ value: "", label: "Escolha o motivo" }, ...LOSS_REASON_OPTIONS]} />
            </Field>
            <Field label="Próximo contato" htmlFor={`${id}-date`} hint="Vira um lembrete para você nesse dia.">
              <Input {...fieldProps(`${id}-date`, { hint: true })} type="date" name="nextContactOn" required min={today()}
                value={date} onChange={(event) => setDate(event.target.value)} readOnly={pending} />
            </Field>
            <Field label="Observação" htmlFor={`${id}-note`} optional>
              <Textarea id={`${id}-note`} name="lossNote" maxLength={OPPORTUNITY_NOTE_MAX} value={note}
                onChange={(event) => setNote(event.target.value)} readOnly={pending} />
            </Field>
          </>
        )}
        <FormFeedback error={state?.ok === false ? state.error : undefined} />
        <Actions close={close} pending={pending} disabled={!ready} label="Mover" />
      </form>
    </Modal>
  );
}

export function NewOpportunityDialog({ card, funnels, funnelKey, suggestion, previous, heading, close }: {
  card: Pick<OpportunityRef, "leadId" | "name">; funnels: { key: string; name: string }[]; funnelKey: string; suggestion: string;
  /** Oportunidade que deu origem a esta (ganhou a avaliação, abre o tratamento). */
  previous?: string; heading: string; close: () => void;
}) {
  const id = useId();
  const [funnel, setFunnel] = useState(funnelKey);
  const [title, setTitle] = useState(suggestion);
  const [state, submit, pending] = useActionState(addOpportunity, null);
  useActionToast(state, pending, { entity: "lead", action: "create" });
  useEffect(() => { if (state?.ok) close(); }, [state, close]);

  return (
    <Modal open onClose={() => { if (!pending) close(); }} title={heading} description={card.name}>
      <form action={submit} className="space-y-4">
        <input type="hidden" name="leadId" value={card.leadId} />
        {previous && <input type="hidden" name="previousOpportunityId" value={previous} />}
        <Field label="Funil" htmlFor={`${id}-funnel`} labelId={`${id}-funnel-label`}>
          <SelectMenu name="funnel" accent="signal" label="Funil" labelledBy={`${id}-funnel-label`} value={funnel} onChange={setFunnel}
            disabled={pending} options={funnels.map(({ key, name }) => ({ value: key, label: name }))} />
        </Field>
        <Field label="Título" htmlFor={`${id}-title`}>
          <Input {...fieldProps(`${id}-title`)} name="title" required maxLength={OPPORTUNITY_TITLE_MAX} autoFocus
            placeholder="Ex: Implante" value={title} onChange={(event) => setTitle(event.target.value)} readOnly={pending} />
        </Field>
        <FormFeedback error={state?.ok === false ? state.error : undefined} />
        <Actions close={close} pending={pending} disabled={!title.trim()} label="Abrir oportunidade" />
      </form>
    </Modal>
  );
}

export function EditOpportunityDialog({ card, interests, close, openAnother, owners }: {
  card: OpportunityRef; interests: { value: string; label: string }[]; close: () => void; openAnother?: () => void;
  /** Com a lista, o diálogo também escolhe o responsável. */
  owners?: { current: string | null; users: { id: string; name: string }[] };
}) {
  const id = useId();
  const [title, setTitle] = useState(card.title);
  const [interest, setInterest] = useState(card.interest ?? "");
  const [owner, setOwner] = useState(owners?.current ?? "");
  const [value, setValue] = useState(card.valueCents === null ? "" : formatBRL(card.valueCents).replace(/R\$\s*/, ""));
  const [state, submit, pending] = useActionState(editOpportunity, null);
  useActionToast(state, pending, { entity: "lead", action: "update" });
  useEffect(() => { if (state?.ok) close(); }, [state, close]);

  return (
    <Modal open onClose={() => { if (!pending) close(); }} title="Editar oportunidade" description={card.name}>
      <form action={submit} className="space-y-4">
        <input type="hidden" name="opportunityId" value={card.id} />
        <Field label="Título" htmlFor={`${id}-title`}>
          <Input {...fieldProps(`${id}-title`)} name="title" required maxLength={OPPORTUNITY_TITLE_MAX}
            value={title} onChange={(event) => setTitle(event.target.value)} readOnly={pending} />
        </Field>
        <Field label="Interesse" htmlFor={`${id}-interest`} labelId={`${id}-interest-label`} optional>
          <SelectMenu name="interest" accent="signal" label="Interesse" labelledBy={`${id}-interest-label`} value={interest} onChange={setInterest}
            disabled={pending} options={[{ value: "", label: "Não informado" }, ...interests]} />
        </Field>
        <Field label="Valor estimado (R$)" htmlFor={`${id}-value`} optional>
          <Input {...fieldProps(`${id}-value`)} name="value" inputMode="decimal" placeholder="1.500,00"
            value={value} onChange={(event) => setValue(event.target.value)} readOnly={pending} />
        </Field>
        {owners && (
          <Field label="Responsável" htmlFor={`${id}-owner`} labelId={`${id}-owner-label`} optional>
            <SelectMenu name="ownerUserId" accent="signal" label="Responsável" labelledBy={`${id}-owner-label`} value={owner} onChange={setOwner}
              disabled={pending} options={[{ value: "", label: "Ninguém" }, ...owners.users.map((user) => ({ value: user.id, label: user.name }))]} />
          </Field>
        )}
        <FormFeedback error={state?.ok === false ? state.error : undefined} />
        <div className="flex flex-wrap items-center justify-end gap-2">
          {openAnother && <Button type="button" variant="action" onClick={openAnother} disabled={pending} className="mr-auto">Nova oportunidade</Button>}
          <Actions close={close} pending={pending} disabled={!title.trim()} label="Salvar" />
        </div>
      </form>
    </Modal>
  );
}
