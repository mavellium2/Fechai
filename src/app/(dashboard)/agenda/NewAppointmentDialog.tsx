"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import { useActionToast } from "@/components/ui/toast";
import { useRouter } from "next/navigation";
import { CalendarPlus, X } from "lucide-react";
import posthog from "posthog-js";
import { Button } from "@/components/ui/button";
import { UnsavedForm, useUnsavedNavigation } from "@/components/ui/unsaved-changes";
import { Field, fieldProps } from "@/components/ui/field";
import { Alert, FormFeedback } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { SelectMenu } from "@/components/ui/select-menu";
import { createManualAppointment } from "./actions";
import { KIND_OPTIONS } from "./AppointmentClassification";

export type ContactOption = { id: string; label: string };

/**
 * Marcar horário à mão — o cliente que ligou em vez de escrever no WhatsApp.
 *
 * `<dialog>` nativo com `showModal()`, como o resto do produto: foco preso,
 * Esc, `inert` na página e devolução do foco ao gatilho vêm do navegador.
 */
export function NewAppointmentDialog({
  contacts,
  defaultDate,
  defaultDuration,
  durations = [],
  requiresContact = false,
  triggerLabel = "Marcar horário",
  recovery,
  unitId = null,
}: {
  contacts: ContactOption[];
  /** Dia aberto no calendário — já vem preenchido para poupar dois cliques. */
  defaultDate: string;
  defaultDuration: number;
  /**
   * Durações por tipo de atendimento configuradas na ação. Aqui viram atalhos
   * que preenchem o campo de minutos, não um select que o substitui: marcar à
   * mão é a tela do caso fora do comum ("o dentista pediu 20 min para esse"),
   * e trocar o número livre por uma lista fechada tiraria justamente isso.
   */
  durations?: { label: string; minutes: number }[];
  requiresContact?: boolean;
  /** Texto do gatilho conforme o lugar onde o diálogo aparece. */
  triggerLabel?: string;
  recovery?: { id: string; title: string; leadId: string };
  /** SEG-07: a unidade escolhida na agenda; o servidor confere se é da pessoa. */
  unitId?: string | null;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const confirmNavigation = useUnsavedNavigation();
  const close = () => confirmNavigation(() => ref.current?.close(), ref.current);
  const durationRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [state, formAction, pending] = useActionState(createManualAppointment, null);
  useActionToast(state, pending, { entity: "agendamento", action: "create" });
  // Controlado (o `SelectMenu` só existe assim): o reset nativo do formulário
  // não o alcança, então volta ao vazio a cada abertura.
  const [kind, setKind] = useState("");
  const kindLabelId = useId();

  // Fecha e atualiza a lista quando o servidor confirmou.
  useEffect(() => {
    if (state?.ok) {
      ref.current?.close();
      router.refresh();
    }
  }, [state, router]);

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => { setKind(""); ref.current?.showModal(); }}>
        <CalendarPlus size={14} aria-hidden />
        {triggerLabel}
      </Button>
      {state?.warning && <Alert tone="warn">{state.warning}</Alert>}

      <dialog
        ref={ref}
        onCancel={(event) => { event.preventDefault(); close(); }}
        aria-labelledby={kindLabelId + "-novo-agendamento-title"}
        className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-surface border border-white/15 bg-ink p-6 text-white backdrop:bg-ink/70"
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 id={kindLabelId + "-novo-agendamento-title"} className="font-display text-lg font-semibold">
              Marcar horário
            </h2>
            <p className="mt-1 text-sm text-white/55">
              Para quem ligou ou passou na loja. Aqui você pode marcar fora do horário de
              atendimento — o limite vale só para o agente.
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Fechar"
            className="shrink-0 rounded-control p-1 text-white/60 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris"
          >
            <X size={18} aria-hidden />
          </button>
        </div>

        <UnsavedForm label="Novo agendamento" result={state} resetOnSuccess
          action={formAction}
          className="space-y-5"
          onSubmit={() => posthog.capture("appointment_creation_submitted")}
        >
          {unitId && <input type="hidden" name="unitId" value={unitId} />}
          {recovery && <>
            <input type="hidden" name="recoveredFromId" value={recovery.id} />
            <input type="hidden" name="leadId" value={recovery.leadId} />
            <p className="text-sm">A falta ficará no histórico. Escolha uma nova data para o mesmo contato.</p>
          </>}
          <Field label="Assunto" htmlFor={kindLabelId + "-ag-title"}>
            <Input
              {...fieldProps(kindLabelId + "-ag-title")}
              name="title"
              defaultValue={recovery?.title}
              placeholder="Ex: Aula experimental — Marina"
              maxLength={120}
              required
            />
          </Field>

          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Data" htmlFor={kindLabelId + "-ag-date"}>
              <Input
                {...fieldProps(kindLabelId + "-ag-date")}
                type="date"
                name="date"
                defaultValue={defaultDate}
                required
              />
            </Field>
            <Field label="Hora" htmlFor={kindLabelId + "-ag-time"}>
              <Input {...fieldProps(kindLabelId + "-ag-time")} type="time" name="time" required />
            </Field>
            <Field label="Duração (min)" htmlFor={kindLabelId + "-ag-duration"}>
              <Input
                {...fieldProps(kindLabelId + "-ag-duration")}
                ref={durationRef}
                type="number"
                name="durationMinutes"
                min={5}
                max={480}
                step={5}
                defaultValue={defaultDuration}
                required
              />
              {durations.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {durations.map((d) => (
                    <button
                      key={d.label}
                      type="button"
                      onClick={() => {
                        if (durationRef.current) durationRef.current.value = String(d.minutes);
                      }}
                      className="rounded-control border border-white/15 px-2.5 py-1 text-xs text-white/70 transition-colors hover:border-iris/60 hover:bg-iris/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris"
                    >
                      {d.label} · {d.minutes} min
                    </button>
                  ))}
                </div>
              )}
            </Field>
            <Field label="Contato" htmlFor={kindLabelId + "-ag-lead"} optional={!requiresContact}
              hint={requiresContact ? "Obrigatório para identificar o paciente no Clinicorp." : undefined}>
              <Select {...fieldProps(kindLabelId + "-ag-lead", { hint: requiresContact })} name="leadId" defaultValue={recovery?.leadId ?? ""} disabled={!!recovery} required={requiresContact}>
                <option value="">{requiresContact ? "Selecione o contato" : "Sem contato vinculado"}</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          {/* Tipo e procedimento são perguntas diferentes: "avaliação para implante". */}
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <p id={kindLabelId} className="mb-1.5 text-sm font-medium text-white/80">
                Tipo <span className="font-normal text-white/45">(opcional)</span>
              </p>
              <SelectMenu
                options={KIND_OPTIONS}
                value={kind}
                onChange={setKind}
                name="kind"
                label="Tipo do agendamento"
                labelledBy={kindLabelId}
              />
            </div>
            <Field label="Procedimento" htmlFor={kindLabelId + "-ag-procedure"} optional>
              <Input
                {...fieldProps(kindLabelId + "-ag-procedure")}
                name="procedure"
                placeholder="Ex: implante, clareamento"
                maxLength={120}
              />
            </Field>
          </div>

          <Field label="Observações" htmlFor={kindLabelId + "-ag-notes"} optional>
            <Textarea
              {...fieldProps(kindLabelId + "-ag-notes")}
              name="notes"
              rows={3}
              maxLength={500}
              placeholder="O que precisa estar pronto, o que foi combinado..."
            />
          </Field>

          <FormFeedback error={state?.error} />

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={close}>
              Cancelar
            </Button>
            <Button type="submit" loading={pending} loadingLabel="Marcando">
              Marcar
            </Button>
          </div>
        </UnsavedForm>
      </dialog>
    </>
  );
}
