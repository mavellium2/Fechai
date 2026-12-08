"use client";

import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { FormFeedback } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResult } from "@/components/ui/toast/types";
import { useActionToast } from "@/components/ui/toast/use-save-feedback";
import { grantSupportWrite, requestConversationApproval, saveSupportClinicName } from "./actions";

type Request = { status: string; expiresLabel: string };

export function SupportConversationTools({ required, request }: { required: boolean; request: Request | null }) {
  const router = useRouter();
  const [state, submit, pending] = useActionState<ActionResult | null, FormData>(requestConversationApproval, null);
  useActionToast(state, pending, { entity: "pedido de aprovação", action: "create" });
  const canRead = !required || request?.status === "APPROVED";

  return (
    <Card className="space-y-4 p-5 lg:p-6">
      <CardTitle>Conversas e áudios</CardTitle>
      {canRead ? (
        <>
          <p className="text-sm text-white/70">
            {required && request ? `O Dono aprovou a consulta até ${request.expiresLabel}, dentro da validade desta sessão.`
              : "A clínica permite consulta durante a sessão de suporte."}
          </p>
          <ButtonLink href="/admin/suporte/conversas" prefetch={false} size="sm" variant="outline">Abrir conversas</ButtonLink>
        </>
      ) : request ? (
        <>
          <p className="text-sm text-white/70">
            {request.status === "DENIED" ? "A clínica recusou o pedido." :
              request.status === "REVOKED" ? "A clínica revogou o acesso." : `Aguardando aprovação do Dono até ${request.expiresLabel}.`}
          </p>
          <Button type="button" size="sm" variant="outline" onClick={() => router.refresh()}>Atualizar situação</Button>
        </>
      ) : (
        <form action={submit} className="space-y-3">
          <p className="text-sm text-white/70">Envie um pedido ao Dono com o chamado e o motivo desta sessão. O pedido vale por 24 horas.</p>
          <FormFeedback error={state?.error} />
          <Button type="submit" size="sm" variant="outline" loading={pending}>Pedir aprovação</Button>
        </form>
      )}
    </Card>
  );
}

export function SupportWriteTools({ granted, clinicName }: { granted: boolean; clinicName: string }) {
  const [grant, enable, enabling] = useActionState(grantSupportWrite, null);
  const [result, save, saving] = useActionState(saveSupportClinicName, null);
  useActionToast(grant, enabling, { entity: "liberação de edição", action: "update" });
  useActionToast(result, saving, { entity: "nome da clínica", action: "update" });

  return (
    <Card className="space-y-4 p-5 lg:p-6">
      <CardTitle>Edição de suporte</CardTitle>
      {granted ? (
        <form action={save} className="space-y-3">
          <Field label="Nome da clínica" htmlFor="support-clinic-name">
            <Input id="support-clinic-name" name="clinicName" defaultValue={clinicName} minLength={2} maxLength={120} required />
          </Field>
          <FormFeedback error={result?.error} />
          <Button type="submit" size="sm" variant="action" loading={saving}>Salvar nome</Button>
        </form>
      ) : (
        <form action={enable} className="space-y-3">
          <p className="text-sm text-white/70">Justifique a alteração do nome da clínica. A liberação dura até o fim desta sessão e fica registrada no histórico.</p>
          <Field label="Justificativa da alteração" htmlFor="support-write-reason">
            <Textarea id="support-write-reason" name="reason" minLength={12} maxLength={300} required />
          </Field>
          <FormFeedback error={grant?.error} />
          <Button type="submit" size="sm" variant="outline" loading={enabling}>Liberar edição</Button>
        </form>
      )}
    </Card>
  );
}
