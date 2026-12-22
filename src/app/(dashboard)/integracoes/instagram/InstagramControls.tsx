"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Bot, Unplug } from "lucide-react";
import { ConfirmButton } from "@/components/ui/confirm-dialog";
import { Switch } from "@/components/ui/switch";
import { useSaveFeedback } from "@/components/ui/toast/use-save-feedback";
import { disconnectInstagramAccount, setInstagramReplies } from "./actions";

/** Interruptor "O agente responde no Instagram". */
export function InstagramRepliesControl({ agentReplies, unitId }: { agentReplies: boolean; unitId?: string }) {
  const [on, setOn] = useState(agentReplies);
  const router = useRouter();
  const save = useSaveFeedback({ entity: "resposta do agente", gender: "f" });

  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 items-start gap-3">
        <span
          aria-hidden
          className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
            on ? "bg-success/20 text-success" : "bg-white/10 text-white/60"
          }`}
        >
          <Bot size={18} />
        </span>
        <div className="min-w-0">
          <p className="font-medium text-white">
            {on ? "O agente responde no Instagram" : "O agente não responde no Instagram"}
          </p>
          <p id="instagram-replies-desc" className="mt-0.5 max-w-prose text-sm text-white/65">
            {on
              ? "Desligue para só receber as mensagens: elas continuam chegando em Conversas para a equipe."
              : "As mensagens chegam em Conversas para a equipe, sem resposta automática. Ligue para o agente voltar a responder."}
          </p>
        </div>
      </div>
      <Switch
        checked={on}
        onCheckedChange={(next) =>
          void save
            .run(async () => {
              const res = await setInstagramReplies(next, unitId);
              if (res.ok) setOn(next);
              return res;
            })
            .then(() => router.refresh())
        }
        loading={save.saving}
        disabled={save.saving}
        label={`Agente no Instagram ${on ? "ligado" : "desligado"}`}
        describedBy="instagram-replies-desc"
      />
    </div>
  );
}

/** Desconectar, com confirmação. */
export function InstagramDisconnectControl({ unitId }: { unitId?: string }) {
  const router = useRouter();
  const save = useSaveFeedback({ entity: "conexão do Instagram", gender: "f" });

  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 items-start gap-3">
        <span
          aria-hidden
          className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-danger/15 text-danger"
        >
          <Unplug size={18} />
        </span>
        <div className="min-w-0">
          <p className="font-medium text-white">Desconectar Instagram</p>
          <p className="mt-0.5 max-w-prose text-sm text-white/65">
            O agente para de receber e responder mensagens do Direct. As conversas já feitas ficam salvas em Conversas.
          </p>
        </div>
      </div>
      <ConfirmButton
        variant="destructive"
        confirm={{
          title: "Desconectar o Instagram?",
          description:
            "O agente deixa de responder o Direct. As conversas continuam salvas e você pode conectar de novo quando quiser.",
          confirmLabel: "Desconectar",
          tone: "danger",
        }}
        onConfirm={async () => {
          await save.run(() => disconnectInstagramAccount(unitId));
          router.refresh();
        }}
        disabled={save.saving}
      >
        Desconectar
      </ConfirmButton>
    </div>
  );
}
