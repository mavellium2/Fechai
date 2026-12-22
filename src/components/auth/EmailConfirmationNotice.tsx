"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { resendVerificationEmail, type ResendState } from "@/app/(dashboard)/integracoes/email-confirmation-actions";

/** Aviso nas telas de conexão enquanto o e-mail não foi confirmado. */
export function EmailConfirmationNotice({ email }: { email: string }) {
  const [state, action, pending] = useActionState<ResendState>(resendVerificationEmail, null);

  return (
    <Alert tone="warn">
      Confirme seu e-mail para conectar o WhatsApp. Enviamos um link para <strong className="break-all">{email}</strong>.
      <form action={action} className="mt-2 flex flex-wrap items-center gap-3">
        <Button type="submit" variant="outline" size="sm" loading={pending} loadingLabel="Enviando">
          Reenviar link
        </Button>
        {state && <span role="status">{state.message}</span>}
      </form>
    </Alert>
  );
}
