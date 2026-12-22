"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Switch } from "@/components/ui/switch";
import { useSaveFeedback } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { setWhatsappAgentEnabled } from "./whatsapp-control-actions";
import { agentStatusLabel } from "./agent-status";

type ActionResult = { ok: boolean; error?: string; info?: string };

/**
 * Interruptor otimista: troca na hora, chama a ação e volta ao valor anterior
 * se ela falhar. O retorno (sucesso ou erro) vira toast. Quando a página
 * recarrega com outro valor (ex.: o mesmo interruptor em outro ponto da tela),
 * o estado local acompanha.
 */
export function useOptimisticSwitch(
  serverValue: boolean,
  action: (next: boolean) => Promise<ActionResult>,
  entity: string,
) {
  const router = useRouter();
  const save = useSaveFeedback({ entity, action: "update" });
  const [value, setValue] = useState(serverValue);
  const [seen, setSeen] = useState(serverValue);
  if (serverValue !== seen) {
    setSeen(serverValue);
    setValue(serverValue);
  }

  const pending = save.status === "loading";

  function toggle(next: boolean) {
    const previous = value;
    setValue(next);
    void save
      .run(async () => {
        const res = await action(next);
        if (!res.ok) setValue(previous);
        return res;
      })
      .then(() => router.refresh());
  }

  return { value, pending, toggle };
}

/** Liga/pausa o agente da conta (mesma ação e mesma regra do bloco "Regras da conta"). */
export function useAgentEnabled(agentEnabled: boolean) {
  return useOptimisticSwitch(agentEnabled, setWhatsappAgentEnabled, "agente");
}

/** "Agente respondendo" / "Agente pausado": interruptor para a faixa de resumo. */
export function AgentStatusToggle({
  agentName,
  agentEnabled,
}: {
  agentName: string;
  agentEnabled: boolean;
}) {
  const { value, pending, toggle } = useAgentEnabled(agentEnabled);
  const label = agentStatusLabel(value);

  return (
    <div className="inline-flex items-center gap-3">
      <span className="flex items-center gap-2 text-sm font-medium text-white">
        <span
          aria-hidden
          className={cn("h-2 w-2 rounded-full", value ? "bg-success" : "bg-danger")}
        />
        <span aria-live="polite">{label}</span>
      </span>
      <Switch
        checked={value}
        onCheckedChange={toggle}
        disabled={pending}
        label={`${label}: ${agentName}`}
      />
    </div>
  );
}
