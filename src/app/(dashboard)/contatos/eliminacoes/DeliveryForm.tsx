"use client";

import { useActionState } from "react";
import { FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useActionToast } from "@/components/ui/toast";
import { updateErasureDelivery } from "./actions";

export function DeliveryForm({ protocol, retry }: { protocol: string; retry: boolean }) {
  const [state, submit, pending] = useActionState(updateErasureDelivery.bind(null, protocol), null);
  useActionToast(state, pending, { entity: "remoção externa", gender: "f" });
  return (
    <form action={submit} className="space-y-3">
      <input type="hidden" name="action" value={retry ? "retry" : "confirm"} />
      <label className="flex items-start gap-2">
        <input type="checkbox" required name="confirmed" disabled={pending} className="mt-1 size-4 shrink-0 accent-signal" />
        {retry ? "Confirmo a nova tentativa de remoção nos destinos pendentes." : "Conferi todos os destinos e registrei as evidências."}
      </label>
      <FormFeedback error={state?.error} />
      <Button type="submit" variant={retry ? "destructive" : "action"} loading={pending}>
        {retry ? "Repetir remoção" : "Concluir conferência"}
      </Button>
    </form>
  );
}
