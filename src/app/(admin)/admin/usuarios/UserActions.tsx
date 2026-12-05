"use client";

import { useState, useTransition } from "react";
import { Eye, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { impersonateUser } from "../../actions";
import { UserPasswords, type TenantUser } from "../clientes/UserPasswords";

/** Ver o painel como a pessoa e trocar a senha dela. */
export function UserActions({ user, name, canImpersonate }: { user: TenantUser; name: string; canImpersonate: boolean }) {
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function impersonate() {
    setError(null);
    start(async () => {
      // No sucesso a action redireciona; só volta resultado quando recusa.
      const result = await impersonateUser(user.id);
      if (result && !result.ok) setError(result.error ?? "Não foi possível entrar como essa pessoa.");
    });
  }

  return (
    <>
      <div className="flex justify-end gap-2">
        {canImpersonate && (
          <Button size="sm" variant="outline" loading={pending} loadingLabel="Entrando" onClick={impersonate} aria-label={`Ver como ${name}`}>
            <Eye size={14} aria-hidden />
            Ver como
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => setPasswordOpen(true)} aria-haspopup="dialog" aria-label={`Senha de ${name}`}>
          <KeyRound size={14} aria-hidden />
          Senha
        </Button>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      {passwordOpen && (
        <Modal open onClose={() => setPasswordOpen(false)} title="Senha do usuário" description={name === user.email ? undefined : name}>
          <div className="text-left [&>section]:border-t-0 [&>section]:pt-0">
            <UserPasswords users={[user]} />
          </div>
        </Modal>
      )}
    </>
  );
}
