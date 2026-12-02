"use client";

import { useActionState } from "react";
import { useActionToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { signOutEverywhere } from "./actions";

/** "Sair de todos os dispositivos" (SEG-04). Encerra também a sessão deste aparelho. */
export function SessionsForm() {
  const [state, formAction, pending] = useActionState(signOutEverywhere, null);
  useActionToast(state, pending, { entity: "sessões", gender: "f", plural: true, action: "update" });

  return (
    <form action={formAction} className="space-y-3">
      <p className="text-sm text-white/60">
        Encerra o acesso em todos os computadores e celulares em que você entrou, inclusive este. Use se esqueceu a
        conta aberta em outro lugar ou se acha que alguém sabe a sua senha.
      </p>
      <Button type="submit" variant="outline" loading={pending} loadingLabel="Encerrando">
        Sair de todos os dispositivos
      </Button>
    </form>
  );
}
