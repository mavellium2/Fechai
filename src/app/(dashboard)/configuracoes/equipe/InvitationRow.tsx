"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-dialog";
import { CopyButton } from "@/components/ui/copy-button";
import { useSaveFeedback } from "@/components/ui/toast";
import { resendInvitationAction, revokeInvitationAction } from "./actions";

export type InvitationRowData = {
  id: string;
  email: string;
  role: string;
  expired: boolean;
  expiresAt: string;
  invitedBy: string | null;
};

/** Convite em aberto: reenviar (link novo) ou cancelar. */
export function InvitationRow({ invitation }: { invitation: InvitationRowData }) {
  const save = useSaveFeedback({ entity: "convite" });
  const [link, setLink] = useState<string | null>(null);

  async function resend() {
    const result = await save.run(() => resendInvitationAction(invitation.id));
    setLink(result.ok && "inviteUrl" in result && typeof result.inviteUrl === "string" ? result.inviteUrl : null);
  }

  return (
    <li className="space-y-2 py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-white">
            <span className="truncate">{invitation.email}</span>
            <Badge>{invitation.role}</Badge>
            {invitation.expired && <Badge tone="warn">Vencido</Badge>}
          </p>
          <p className="text-xs text-white/50">
            {invitation.expired ? `Venceu em ${invitation.expiresAt}` : `Vale até ${invitation.expiresAt}`}
            {invitation.invitedBy ? ` · convidado por ${invitation.invitedBy}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" loading={save.saving} onClick={resend}>Reenviar</Button>
          <ConfirmButton
            size="sm"
            variant="ghost"
            confirm={{
              title: "Cancelar convite",
              description: `O link enviado para ${invitation.email} deixa de valer. Para convidar de novo, crie outro convite.`,
              confirmLabel: "Cancelar convite",
              cancelLabel: "Voltar",
              tone: "danger",
            }}
            onConfirm={async () => { await save.run(() => revokeInvitationAction(invitation.id)); }}
          >
            Cancelar
          </ConfirmButton>
        </div>
      </div>
      {link && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="min-w-0 flex-1 break-all font-mono text-xs text-white/70">{link}</p>
          <CopyButton value={link} size="sm" variant="outline" label="Copiar link" />
        </div>
      )}
    </li>
  );
}
