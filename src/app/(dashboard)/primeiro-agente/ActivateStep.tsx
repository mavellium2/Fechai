"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { callWhatsapp } from "./WhatsappStep";

type Props = {
  /** "pacientes" ou "clientes", para dizer a quem o agente passa a responder. */
  audience: string;
  /** Há número conectado e confirmado: só então dá para ativar. */
  ready: boolean;
};

/** Passo "Ativar": o agente passa a responder contatos reais. O servidor confirma a conexão de novo. */
export function ActivateStep({ audience, ready }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function activate() {
    setBusy(true);
    setError("");
    const res = await callWhatsapp("activate");
    if (res.ok) return router.push("/inicio");
    setError(res.error);
    setBusy(false);
  }

  return (
    <section aria-labelledby="etapa-ativar" className="space-y-3 rounded-xl border border-ink/10 bg-white p-4">
      <h2 id="etapa-ativar" className="font-display text-xl font-semibold text-ink">Ativar o agente</h2>
      {ready ? (
        <p className="max-w-prose text-base text-ink">
          <strong>Ao ativar, o agente passa a responder {audience} reais</strong> que escreverem no número conectado, a qualquer hora.
          Você pode desligá-lo depois em Agentes.
        </p>
      ) : (
        <p className="max-w-prose text-sm text-neutral">Conecte o WhatsApp para poder ativar. Até lá o agente fica desligado.</p>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <Button type="button" variant="cta" disabled={!ready || busy} loading={busy} loadingLabel="Ativando" onClick={activate}>
        Ativar o agente
      </Button>
    </section>
  );
}
