"use client";

import { useActionState } from "react";
import { useActionToast } from "@/components/ui/toast";
import { Plus } from "lucide-react";
import posthog from "posthog-js";
import { Button } from "@/components/ui/button";
import type { AgentUsage } from "@/modules/agents/manage";
import { startNewAgentAction } from "./criar-actions";

/**
 * Criação de agente. Sem pergunta antes: cria um rascunho desligado, com nome
 * provisório, e a action leva direto à tela de criação, onde o assistente
 * pergunta o que o agente vai fazer.
 */
export function NewAgentButton({ usage, variant = "button" }: { usage: AgentUsage; variant?: "button" | "shortcut" }) {
  const [state, formAction, pending] = useActionState(startNewAgentAction, null);
  useActionToast(state, pending, { entity: "agente", action: "create" });
  const shortcut = variant === "shortcut";
  const label = shortcut ? "Novo agente" : "Criar agente";

  if (!usage.canCreate) {
    return (
      <Button type="button" variant="outline" size="sm" className={shortcut ? "agent-shortcut" : undefined}
        disabled title={`Seu plano permite ${usage.limit} agente(s)`}>
        <Plus size={14} aria-hidden />
        {label}
      </Button>
    );
  }

  return (
    <form action={formAction} onSubmit={() => posthog.capture("agent_creation_submitted")}>
      <Button type="submit" size="sm" variant={shortcut ? "ghost" : "default"} className={shortcut ? "agent-shortcut" : undefined}
        loading={pending} loadingLabel="Criando agente">
        <Plus size={14} aria-hidden />
        {label}
      </Button>
    </form>
  );
}
