"use client";

import { useState } from "react";
import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SupportAccessButton } from "../clientes/ImpersonateButton";
import { UserPasswords, type TenantUser } from "../clientes/UserPasswords";

export function UserActions({ user, name, canImpersonate }: { user: TenantUser; name: string; canImpersonate: boolean }) {
  const [passwordOpen, setPasswordOpen] = useState(false);

  return (
    <>
      <div className="flex justify-end gap-2">
        {canImpersonate && <SupportAccessButton targetLabel={name} userId={user.id} />}
        <Button size="sm" variant="ghost" onClick={() => setPasswordOpen(true)} aria-haspopup="dialog" aria-label={`Senha de ${name}`}>
          <KeyRound size={14} aria-hidden />
          Senha
        </Button>
      </div>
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
