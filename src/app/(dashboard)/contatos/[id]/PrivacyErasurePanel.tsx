"use client";

import { useActionState, useId, useState } from "react";
import { FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { SelectMenu } from "@/components/ui/select-menu";
import { useActionToast } from "@/components/ui/toast";
import { dateLabel, timeLabel } from "@/lib/format";
import { CONTACT_ERASURE_REASON_LABELS } from "@/modules/contacts/privacy-erasure-reasons";
import { saveContactErasureRequest } from "./privacy-erasure-actions";

const REASONS = Object.entries(CONTACT_ERASURE_REASON_LABELS).map(([value, label]) => ({ value, label }));
const REASON_OPTIONS = [{ value: "", label: "Escolha um motivo", disabled: true }, ...REASONS];

type Request = { protocol: string; requestedAt: string; reason: string };

export function PrivacyErasurePanel({ leadId, request }: { leadId: string; request?: Request | null }) {
  const id = useId();
  const [reason, setReason] = useState("");
  const [state, submit, pending] = useActionState(saveContactErasureRequest.bind(null, leadId), null);
  useActionToast(state, pending, { entity: "solicitação de eliminação", gender: "f", action: "create" });

  const protocol = request?.protocol ?? state?.protocol;
  if (protocol) {
    const requestedAt = request ? new Date(request.requestedAt) : null;
    const reasonLabel = REASONS.find(({ value }) => value === request?.reason)?.label;
    return (
      <div className="space-y-3">
        <p className="text-sm text-white/80">Solicitação registrada para revisão. Os dados continuam disponíveis nesta etapa.</p>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-white/60">Protocolo</dt>
            <dd className="break-all font-medium text-white">{protocol}</dd>
          </div>
          {reasonLabel && (
            <div>
              <dt className="text-white/60">Motivo</dt>
              <dd className="text-white">{reasonLabel}</dd>
            </div>
          )}
          {requestedAt && request && (
            <div>
              <dt className="text-white/60">Data do registro</dt>
              <dd className="text-white">
                <time dateTime={request.requestedAt}>{dateLabel(requestedAt)} às {timeLabel(requestedAt)}</time>
              </dd>
            </div>
          )}
        </dl>
      </div>
    );
  }

  if (request === undefined) {
    return <FormFeedback error="Não foi possível conferir se já existe uma solicitação. Atualize a página." />;
  }

  return (
    <form action={submit} className="max-w-lg space-y-4">
      <p className="text-sm text-white/80">Registre o pedido para revisão pela equipe. Os dados continuam disponíveis nesta etapa.</p>
      <Field label="Motivo da solicitação" htmlFor={`${id}-reason`} labelId={`${id}-reason-label`}>
        <SelectMenu name="reason" accent="signal" label="Motivo da solicitação" labelledBy={`${id}-reason-label`}
          value={reason} onChange={setReason} options={REASON_OPTIONS} disabled={pending} />
      </Field>
      <label className="flex items-start gap-2 text-sm text-white/80">
        <input type="checkbox" name="confirmed" required disabled={pending} className="mt-1 size-4 shrink-0 accent-signal" />
        <span>Confirmei a identidade do titular ou a autorização de quem o representa.</span>
      </label>
      <FormFeedback error={state?.ok === false ? state.error : undefined} />
      <Button type="submit" variant="action" loading={pending} disabled={!reason}>Registrar solicitação</Button>
    </form>
  );
}
