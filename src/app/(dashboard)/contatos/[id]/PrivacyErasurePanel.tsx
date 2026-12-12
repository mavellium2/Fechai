"use client";

import { useActionState, useId, useState } from "react";
import { FormFeedback } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, fieldProps } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SelectMenu } from "@/components/ui/select-menu";
import { useActionToast } from "@/components/ui/toast";
import { dateLabel, timeLabel } from "@/lib/format";
import {
  CONTACT_ERASURE_REASON_LABELS,
  CONTACT_ERASURE_RETURN_REASON_LABELS,
  CONTACT_ERASURE_STATUS_LABELS,
} from "@/modules/contacts/privacy-erasure-reasons";
import { saveContactErasureRequest, saveContactErasureReview } from "./privacy-erasure-actions";
import { eraseContact } from "../eliminacoes/actions";

const REASONS = Object.entries(CONTACT_ERASURE_REASON_LABELS).map(([value, label]) => ({ value, label }));
const REASON_OPTIONS = [{ value: "", label: "Escolha um motivo", disabled: true }, ...REASONS];

const REVIEW_OPTIONS = [
  { value: "", label: "Escolha uma decisão", disabled: true },
  { value: "APPROVE", label: "Registrar aprovação" },
  { value: "RETURN_FOR_REVIEW", label: "Devolver para revisão" },
];
const RETURN_OPTIONS = [
  { value: "", label: "Escolha um motivo", disabled: true },
  ...Object.entries(CONTACT_ERASURE_RETURN_REASON_LABELS).map(([value, label]) => ({ value, label })),
];

type Request = {
  protocol: string;
  requestedAt: string;
  reason: string;
  status: keyof typeof CONTACT_ERASURE_STATUS_LABELS;
  reviewedAt: string | null;
  revision: number;
  reviewReference: string | null;
  returnReason: keyof typeof CONTACT_ERASURE_RETURN_REASON_LABELS | null;
};

export function PrivacyErasurePanel({
  leadId,
  request,
  canReview,
  hasPreview,
  executionEnabled,
  canSuppress,
}: {
  leadId: string;
  request?: Request | null;
  canReview: boolean;
  hasPreview: boolean;
  executionEnabled: boolean;
  canSuppress: boolean;
}) {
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
        <p className="text-sm text-white/80">Os dados continuam disponíveis durante a revisão e após o registro da decisão.</p>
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
          <div>
            <dt className="text-white/60">Situação</dt>
            <dd className="text-white">{CONTACT_ERASURE_STATUS_LABELS[request?.status ?? "PENDING"]}</dd>
          </div>
          {request?.reviewedAt && (
            <div>
              <dt className="text-white/60">Última revisão</dt>
              <dd className="text-white">
                <time dateTime={request.reviewedAt}>{dateLabel(new Date(request.reviewedAt))} às {timeLabel(new Date(request.reviewedAt))}</time>
              </dd>
            </div>
          )}
          {request?.reviewReference && (
            <div>
              <dt className="text-white/60">Referência da aprovação</dt>
              <dd className="text-white">{request.reviewReference}</dd>
            </div>
          )}
          {request?.returnReason && (
            <div>
              <dt className="text-white/60">Motivo da devolução</dt>
              <dd className="text-white">{CONTACT_ERASURE_RETURN_REASON_LABELS[request.returnReason]}</dd>
            </div>
          )}
        </dl>
        {request && canReview && <ReviewForm leadId={leadId} request={request} hasPreview={hasPreview} />}
        {canReview && request?.status === "APPROVED" && (
          <section className="space-y-3 border-t border-white/10 pt-4">
            <h3 className="font-medium text-white">Eliminação definitiva</h3>
            {!executionEnabled ? (
              <p className="text-sm text-white/75">A política de eliminação precisa estar habilitada para esta clínica.</p>
            ) : !hasPreview ? (
              <ButtonLink href={`/contatos/${leadId}?secao=privacidade&impacto=1#previa-de-eliminacao`} prefetch={false}
                variant="outline" size="sm">Conferir prévia antes de eliminar</ButtonLink>
            ) : (
              <ErasureForm key={request.revision} leadId={leadId} request={request} canSuppress={canSuppress} />
            )}
          </section>
        )}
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

function ErasureForm({ leadId, request, canSuppress }: { leadId: string; request: Request; canSuppress: boolean }) {
  const id = useId();
  const [state, submit, pending] = useActionState(eraseContact.bind(null, leadId, request.protocol, request.revision), null);
  useActionToast(state, pending, { entity: "dados do contato", plural: true, action: "delete" });
  return (
    <form action={submit} className="max-w-lg space-y-3 text-sm text-white/80">
      <p>A ficha, as conversas, as consultas e os vínculos serão apagados. A remoção de áudios e de espelhos será solicitada aos serviços conectados. Esta operação é irreversível.</p>
      <Field label="Digite a referência da aprovação" htmlFor={id}>
        <Input id={id} name="reference" required maxLength={27} autoComplete="off" disabled={pending} />
      </Field>
      {canSuppress && (
        <label className="flex items-start gap-2">
          <input type="checkbox" name="suppress" className="mt-1 size-4 shrink-0 accent-signal" disabled={pending} />
          O titular também pediu para bloquear novos contatos neste número.
        </label>
      )}
      <label className="flex items-start gap-2">
        <input type="checkbox" name="confirmed" required className="mt-1 size-4 shrink-0 accent-signal" disabled={pending} />
        Conferi a prévia, os espelhos e as exceções de guarda. Confirmo a eliminação dos dados exclusivos deste titular.
      </label>
      <FormFeedback error={state?.error} />
      <Button type="submit" variant="destructive" loading={pending}>Eliminar dados definitivamente</Button>
    </form>
  );
}

function ReviewForm({ leadId, request, hasPreview }: { leadId: string; request: Request; hasPreview: boolean }) {
  const [state, submit, pending] = useActionState(
    saveContactErasureReview.bind(null, leadId, request.protocol, request.revision),
    null,
  );
  useActionToast(state, pending, { entity: "revisão do pedido de eliminação", gender: "f", action: "update" });

  return (
    <form action={submit} className="space-y-3 border-t border-white/10 pt-4">
      {request.status !== "APPROVED" && !hasPreview && (
        <ButtonLink href={`/contatos/${leadId}?secao=privacidade&impacto=1#previa-de-eliminacao`} prefetch={false}
          variant="outline" size="sm">
          Conferir prévia antes de aprovar
        </ButtonLink>
      )}
      <ReviewFields key={request.revision} request={request} pending={pending} error={state?.error} />
    </form>
  );
}

function ReviewFields({ request, pending, error }: { request: Request; pending: boolean; error?: string }) {
  const id = useId();
  const [decision, setDecision] = useState("");
  const [returnReason, setReturnReason] = useState("");
  const [reference, setReference] = useState("");
  const alreadyApproved = request.status === "APPROVED";
  const approving = decision === "APPROVE";
  const returning = decision === "RETURN_FOR_REVIEW";
  const reviewOptions = alreadyApproved ? REVIEW_OPTIONS.filter(({ value }) => value !== "APPROVE") : REVIEW_OPTIONS;
  const returnOptions = alreadyApproved ? RETURN_OPTIONS : RETURN_OPTIONS.filter(({ value }) => value !== "REVOKED");

  return (
    <fieldset className="max-w-lg space-y-4" disabled={pending}>
      <Field label="Decisão da revisão" htmlFor={`${id}-decision`} labelId={`${id}-decision-label`}>
        <SelectMenu name="decision" accent="signal" label="Decisão da revisão" labelledBy={`${id}-decision-label`}
          value={decision} onChange={setDecision} options={reviewOptions} disabled={pending} />
      </Field>
      {approving && (
        <Field label="Referência da aprovação" htmlFor={`${id}-reference`}
          hint="Informe o código do registro restrito da clínica, como LGPD-123. Use somente o código.">
          <Input {...fieldProps(`${id}-reference`, { hint: true })} name="reference" required maxLength={27}
            pattern="[A-Za-z]{2,16}-[0-9]{1,10}" autoCapitalize="characters" autoComplete="off" spellCheck={false}
            value={reference} onChange={(event) => setReference(event.target.value)} />
        </Field>
      )}
      {returning && (
        <Field label="Motivo da devolução" htmlFor={`${id}-return-reason`} labelId={`${id}-return-reason-label`}>
          <SelectMenu name="returnReason" accent="signal" label="Motivo da devolução" labelledBy={`${id}-return-reason-label`}
            value={returnReason} onChange={setReturnReason} options={returnOptions} disabled={pending} />
        </Field>
      )}
      {decision && (
        <label key={decision} className="flex items-start gap-2 text-sm text-white/80">
          <input type="checkbox" name="confirmed" required className="mt-1 size-4 shrink-0 accent-signal" />
          <span>{approving
            ? "Conferi a prévia e o escopo do pedido. A aprovação consta no registro informado."
            : "Confirmo o motivo da devolução para revisão."}</span>
        </label>
      )}
      <FormFeedback error={error} />
      <Button type="submit" variant="action" loading={pending}
        disabled={!decision || (approving && !reference) || (returning && !returnReason)}>
        Registrar decisão
      </Button>
    </fieldset>
  );
}
