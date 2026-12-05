"use client";

import { Bot, Check, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSaveFeedback } from "@/components/ui/toast";
import { closeConversation, setConversationAgentPaused } from "../actions";
import type { ServiceSituation } from "@/modules/service-queue/situation";

/** Troca de quem atende em um clique, com as mesmas actions da conversa. */
export function QueueActions({ id, name, situation, assigned }: { id: string; name: string; situation: ServiceSituation; assigned: boolean }) {
  const save = useSaveFeedback({ entity: "atendimento" });
  const canAssume = situation !== "human" || !assigned;
  const canReturn = situation === "waiting" || situation === "human";
  return (
    <div className="flex flex-wrap gap-2">
      {canAssume && (
        <Button size="sm" variant={situation === "waiting" ? "cta" : "action"} disabled={save.saving} aria-label={`Assumir o atendimento de ${name}`}
          onClick={() => save.run(() => setConversationAgentPaused(id, true))}>
          <UserRound size={14} aria-hidden />Assumir
        </Button>
      )}
      {canReturn && (
        <Button size="sm" variant="action" disabled={save.saving} aria-label={`Devolver o atendimento de ${name} para a IA`}
          onClick={() => save.run(() => setConversationAgentPaused(id, false))}>
          <Bot size={14} aria-hidden />Devolver para a IA
        </Button>
      )}
      {canReturn && (
        <Button size="sm" variant="ghost" disabled={save.saving} aria-label={`Encerrar o atendimento de ${name}`}
          onClick={() => save.run(() => closeConversation(id))}>
          <Check size={14} aria-hidden />Encerrar
        </Button>
      )}
    </div>
  );
}
