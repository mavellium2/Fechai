"use client";

import { useActionState } from "react";
import { Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { errorToResult, isFrameworkSignal } from "@/components/ui/toast/save-service";
import type { ActionResult } from "@/components/ui/toast/types";
import { useActionToast } from "@/components/ui/toast/use-save-feedback";
import { impersonateUser } from "@/app/(admin)/security-actions";

/** Abre o painel do cliente com um clique. O acesso fica registrado e o Dono é avisado. */
export function ImpersonateButton({ targetLabel, userId, isAdminAccount = false, inactive = false, iconOnly = false }: {
  targetLabel: string;
  userId?: string;
  isAdminAccount?: boolean;
  inactive?: boolean;
  iconOnly?: boolean;
}) {
  const [state, open, pending] = useActionState<ActionResult | null>(async () => {
    try {
      return userId ? await impersonateUser(userId) : null;
    } catch (error) {
      if (isFrameworkSignal(error)) throw error;
      return errorToResult(error);
    }
  }, null);
  useActionToast(state, pending, { entity: "painel do cliente", action: "create" });

  const label = `Abrir o painel de ${targetLabel}`;
  const disabledReason = isAdminAccount
    ? "Conta administrativa não tem painel de cliente"
    : inactive
      ? "Só dá para abrir o painel de contas ativas"
      : userId ? undefined : "Cliente sem usuário para abrir o painel";

  return (
    <form action={open} className="contents">
      <Button
        type="submit"
        size={iconOnly ? "icon" : "sm"}
        variant={iconOnly ? "ghost" : "outline"}
        disabled={Boolean(disabledReason)}
        loading={pending}
        title={disabledReason ?? label}
        aria-label={label}
      >
        <Eye size={15} aria-hidden />
        {!iconOnly && "Abrir painel"}
      </Button>
    </form>
  );
}
