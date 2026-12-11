"use client";

import { Switch } from "@/components/ui/switch";
import { useSaveFeedback } from "@/components/ui/toast";
import { saveContactOptOut } from "./relationship-actions";

/** Salva na hora. Quem pediu para parar na conversa continua sem receber. */
export function OptOutSwitch({ leadId, optedOut, askedToStop, disabled }: { leadId: string; optedOut: boolean; askedToStop: boolean; disabled: boolean }) {
  const save = useSaveFeedback({ entity: "contato", action: "update" });
  return (
    <div className="flex items-start gap-3">
      <Switch accent="signal" label="Aceita disparos" checked={!optedOut && !askedToStop} disabled={disabled || askedToStop}
        onCheckedChange={async (accepts) => { await save.run(() => saveContactOptOut(leadId, !accepts)); }} />
      <p className="min-w-0 text-xs text-white/55">
        {askedToStop ? "Pediu para parar na conversa. Lembretes de consulta continuam." : "Disparos, pesquisa e follow-up. Lembretes de consulta continuam."}
      </p>
    </div>
  );
}
