"use client";

import { useActionState } from "react";
import { ArrowLeft, Eye } from "lucide-react";
import { requestConversationApproval, stopImpersonation } from "@/app/(admin)/security-actions";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/components/ui/toast/types";
import { useActionToast } from "@/components/ui/toast/use-save-feedback";
import type { ConversationAccess } from "@/modules/admin/support-panel";

const CONVERSATIONS: Record<ConversationAccess, string | null> = {
  open: null,
  request: "Conversas, contatos e CRM precisam da aprovação do Dono.",
  PENDING: "Aguardando o Dono aprovar o acesso às conversas.",
  DENIED: "O Dono recusou o acesso às conversas.",
  REVOKED: "O Dono revogou o acesso às conversas.",
};

/** Aviso fixo no topo enquanto o superadmin está no painel de um cliente. */
export function SupportBanner({ tenantName, conversations }: { tenantName: string; conversations: ConversationAccess }) {
  const [state, request, pending] = useActionState<ActionResult | null, FormData>(requestConversationApproval, null);
  useActionToast(state, pending, { entity: "pedido de aprovação", action: "create" });

  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-signal/30 bg-signal/10 px-4 py-3 md:px-5">
      <div className="flex min-w-0 items-start gap-2 text-sm text-ink panel:text-white/85">
        <Eye size={16} aria-hidden className="mt-0.5 shrink-0" />
        <p className="min-w-0 break-words">
          Você está no painel de <span className="font-semibold">{tenantName}</span>.{" "}
          {CONVERSATIONS[conversations]}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {conversations === "request" && (
          <form action={request}>
            <Button type="submit" size="sm" variant="ghost" loading={pending}>Pedir aprovação</Button>
          </form>
        )}
        <form action={stopImpersonation}>
          <Button type="submit" size="sm" variant="outline"><ArrowLeft size={14} aria-hidden />Voltar ao admin</Button>
        </form>
      </div>
    </div>
  );
}
