"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { confirmEmailAction, type ConfirmEmailState } from "./actions";

export function ConfirmEmailForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState<ConfirmEmailState>(confirmEmailAction.bind(null, token), null);

  return (
    <div>
      <h1 className="font-display text-2xl font-bold text-ink">Confirmar e-mail</h1>
      {state?.done ? (
        <>
          <Alert tone="success" className="mt-6">E-mail confirmado. Já dá para conectar o WhatsApp.</Alert>
          <ButtonLink href="/integracoes" variant="cta" className="mt-6 w-full">Ir para Integrações</ButtonLink>
        </>
      ) : (
        <>
          <p className="mt-1 text-sm leading-relaxed text-neutral">Falta um clique para liberar a conexão do WhatsApp.</p>
          {state && <Alert tone="danger" className="mt-6">Este link não vale mais. Peça um novo na tela de Integrações.</Alert>}
          <form action={action} className="mt-6">
            <Button type="submit" variant="cta" className="w-full" loading={pending} loadingLabel="Confirmando">
              Confirmar meu e-mail
            </Button>
          </form>
        </>
      )}
    </div>
  );
}
