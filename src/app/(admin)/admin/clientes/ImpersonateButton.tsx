"use client";

import { useState, useTransition } from "react";
import { Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { impersonateUser } from "../../actions";

/** "Ver como": entra no painel do cliente. A action recusa conta suspensa ou de admin; a tela diz o motivo. */
export function ImpersonateButton({ tenantName, userId, isAdminAccount, suspended, iconOnly = false }: {
  tenantName: string;
  /** Dono da conta; sem usuário não há como entrar. */
  userId?: string;
  isAdminAccount: boolean;
  suspended: boolean;
  iconOnly?: boolean;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const reason = isAdminAccount
    ? "Conta do admin — não é possível personificar"
    : suspended
      ? "Cliente suspenso — reative antes de ver como"
      : userId ? null : "Cliente sem usuário para personificar";

  function enter() {
    if (!userId) return;
    setError(null);
    start(async () => {
      const result = await impersonateUser(userId);
      if (result && !result.ok) setError(result.error ?? "Não foi possível personificar.");
    });
  }

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button
        size={iconOnly ? "icon" : "sm"}
        variant={iconOnly ? "ghost" : "outline"}
        disabled={pending || reason !== null}
        title={reason ?? `Entrar no painel como ${tenantName}`}
        aria-label={iconOnly ? `Ver o painel como ${tenantName}` : undefined}
        onClick={enter}
      >
        <Eye size={15} aria-hidden />
        {!iconOnly && "Ver como"}
      </Button>
      {error && <span role="alert" className="font-mono text-micro text-danger">{error}</span>}
    </span>
  );
}
