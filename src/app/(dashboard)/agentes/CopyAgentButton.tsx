"use client";

import { Copy } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useSaveFeedback } from "@/components/ui/toast";
import { startCopyAgentAction } from "./criar-actions";

/** "Copiar e ajustar": cria um rascunho a partir deste agente e abre o chat de criação. */
export function CopyAgentButton({ agentId, canCreate, onDone, className }: { agentId: string; canCreate: boolean; onDone?: () => void; className?: string }) {
  const router = useRouter();
  const feedback = useSaveFeedback({ entity: "cópia do agente", gender: "f" });

  async function copy() {
    let path: string | undefined;
    const result = await feedback.run(async () => {
      const created = await startCopyAgentAction(agentId);
      path = created.path;
      return created;
    });
    if (result.ok && path) {
      onDone?.();
      router.push(path);
    }
  }

  return (
    <Button type="button" variant="ghost" size="sm" className={className} loading={feedback.saving} loadingLabel="Copiando"
      disabled={!canCreate || feedback.saving} title={canCreate ? "Cria um rascunho com as tarefas, os limites e o tom deste agente" : "Limite de agentes do plano atingido"}
      onClick={() => void copy()}>
      <Copy size={14} aria-hidden />Copiar e ajustar
    </Button>
  );
}
