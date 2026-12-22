"use client";

import { useActionState, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useActionToast } from "@/components/ui/toast";
import type { ActionResult } from "@/components/ui/toast/types";
import { reviewSupportConversationRequest, updateSupportConversationPolicy } from "./actions";

const REQUIRE_APPROVAL = "Exigir aprovação para o suporte ver conversas e áudios";

export function SupportPolicyForm({ required }: { required: boolean }) {
  const [draft, setDraft] = useState<boolean | null>(null);
  const [result, formAction, pending] = useActionState(async (previous: ActionResult | null, form: FormData) => {
    const response = await updateSupportConversationPolicy(previous, form);
    if (response.ok) setDraft(null);
    return response;
  }, null);
  const checked = draft ?? required;
  const descriptionId = useId();
  useActionToast(result, pending, { entity: "regra de acesso", gender: "f", action: "update" });

  return (
    <form action={formAction} className="space-y-4">
      <div className="flex items-start gap-4">
        <Switch checked={checked} onCheckedChange={setDraft} disabled={pending} label={REQUIRE_APPROVAL} describedBy={descriptionId} />
        <div className="min-w-0">
          <p className="text-sm font-medium text-ink panel:text-white">{REQUIRE_APPROVAL}</p>
          <p id={descriptionId} className="mt-1 text-sm text-neutral panel:text-white/60">
            {checked
              ? "O Dono decide cada pedido. O prazo para aprovar e o acesso concedido terminam 24 horas após a solicitação."
              : "Durante uma sessão de suporte ativa, o Suporte Mavellium pode consultar conversas e áudios sem um pedido aprovado."}
          </p>
        </div>
      </div>
      <input type="hidden" name="required" value={String(checked)} />
      <Button type="submit" variant="action" size="sm" loading={pending} disabled={checked === required}>
        Salvar regra
      </Button>
    </form>
  );
}

export function SupportDecisionForm({ requestId, ticket, approved }: { requestId: string; ticket: string; approved: boolean }) {
  const [result, formAction, pending] = useActionState(reviewSupportConversationRequest, null);
  useActionToast(result, pending, { entity: "pedido de acesso", action: "update" });

  return (
    <form action={formAction} aria-label={`Revisar chamado ${ticket}`} className="flex flex-wrap gap-2">
      <input type="hidden" name="requestId" value={requestId} />
      {approved ? (
        <Button type="submit" name="decision" value="REVOKED" variant="destructive" size="sm" loading={pending}>
          Revogar acesso
        </Button>
      ) : (
        <>
          <Button type="submit" name="decision" value="APPROVED" variant="action" size="sm" loading={pending}>
            Aprovar acesso
          </Button>
          <Button type="submit" name="decision" value="DENIED" variant="outline" size="sm" disabled={pending}>
            Recusar
          </Button>
        </>
      )}
    </form>
  );
}
