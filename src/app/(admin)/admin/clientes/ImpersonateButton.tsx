"use client";

import { useActionState, useId, useRef, useState } from "react";
import { Eye } from "lucide-react";
import { FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, fieldProps } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Textarea } from "@/components/ui/textarea";
import { errorToResult, isFrameworkSignal } from "@/components/ui/toast/save-service";
import type { ActionResult } from "@/components/ui/toast/types";
import { useActionToast } from "@/components/ui/toast/use-save-feedback";
import { impersonateUser } from "@/app/(admin)/security-actions";

export function ImpersonateButton({ tenantName, userId, isAdminAccount, inactive, iconOnly = false }: {
  tenantName: string;
  userId?: string;
  isAdminAccount: boolean;
  inactive: boolean;
  iconOnly?: boolean;
}) {
  const disabledReason = isAdminAccount
    ? "Conta administrativa indisponível para consulta de suporte"
    : inactive
      ? "A consulta de suporte está disponível para contas ativas"
      : undefined;

  return (
    <SupportAccessButton targetLabel={tenantName} userId={userId} iconOnly={iconOnly} disabledReason={disabledReason} />
  );
}

export function SupportAccessButton({ targetLabel, userId, iconOnly = false, disabledReason }: {
  targetLabel: string;
  userId?: string;
  iconOnly?: boolean;
  disabledReason?: string;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const label = `Acesso de suporte a ${targetLabel}`;

  function close() {
    setOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  }

  return (
    <>
      <Button
        ref={triggerRef}
        type="button"
        size={iconOnly ? "icon" : "sm"}
        variant={iconOnly ? "ghost" : "outline"}
        disabled={!!disabledReason || !userId}
        title={disabledReason ?? (userId ? label : "Cliente sem usuário para consulta de suporte")}
        aria-label={label}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <Eye size={15} aria-hidden />
        {!iconOnly && "Acesso de suporte"}
      </Button>
      {open && userId && (
        // A lista de clientes usa o clique na linha para abrir a ficha.
        <div className="contents" onClick={(event) => event.stopPropagation()}>
          <SupportAccessDialog targetLabel={targetLabel} userId={userId} onClose={close} />
        </div>
      )}
    </>
  );
}

function SupportAccessDialog({ targetLabel, userId, onClose }: {
  targetLabel: string;
  userId: string;
  onClose: () => void;
}) {
  const reasonId = useId();
  const [reason, setReason] = useState("");
  const [state, submit, pending] = useActionState<ActionResult | null, FormData>(async (_previous, formData) => {
    try {
      return await impersonateUser({
        userId,
        reason: String(formData.get("reason") ?? "").trim(),
      });
    } catch (error) {
      if (isFrameworkSignal(error)) throw error;
      return errorToResult(error);
    }
  }, null);
  useActionToast(state, pending, { entity: "acesso de suporte", action: "create" });

  return (
    <Modal
      open
      onClose={() => { if (!pending) onClose(); }}
      title="Acesso de suporte"
      description={`${targetLabel} · Modo consulta, somente leitura.`}
    >
      <form action={submit} className="space-y-4 text-left">
        <Field label="Motivo do acesso" htmlFor={reasonId} hint="Use de 12 a 300 caracteres. Evite nomes, contatos ou outros dados de pacientes.">
          <Textarea
            {...fieldProps(reasonId, { hint: true })}
            name="reason"
            required
            minLength={12}
            maxLength={300}
            rows={3}
            value={reason}
            disabled={pending}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
        <FormFeedback error={state && !state.ok ? state.error ?? "Não foi possível abrir a consulta de suporte." : null} />
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>Cancelar</Button>
          <Button type="submit" loading={pending} loadingLabel="Abrindo consulta de suporte">Abrir consulta</Button>
        </div>
      </form>
    </Modal>
  );
}
