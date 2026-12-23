"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-dialog";
import { useSaveFeedback } from "@/components/ui/toast";
import type { Thinking } from "@/modules/first-agent/think";
import { rollbackPromptAction } from "./pensa-actions";

const dateOf = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

/** Resumo, instruções completas (somente leitura) e versões com "Voltar a esta versão". */
export function ThinkView({ agentId, thinking }: { agentId: string; thinking: Thinking }) {
  const router = useRouter();
  const feedback = useSaveFeedback({ entity: "versão", gender: "f" });
  const [showFull, setShowFull] = useState(false);
  const fullId = useId();

  async function rollback(version: number) {
    const result = await feedback.run(() => rollbackPromptAction(agentId, version));
    if (result.ok) router.refresh();
  }

  if (!thinking.ok) {
    return (
      <section className="pensa-card" aria-labelledby="pensa-resumo">
        <h2 id="pensa-resumo">O que ele entendeu</h2>
        <p>
          {thinking.reason === "not_built"
            ? "Ainda não há instruções montadas. Responda às perguntas do assistente em Criar agente e elas aparecem aqui."
            : "Não consegui carregar as instruções agora. Tente de novo em instantes."}
        </p>
      </section>
    );
  }

  return (
    <>
      <section className="pensa-card" aria-labelledby="pensa-resumo">
        <h2 id="pensa-resumo">O que ele entendeu</h2>
        {thinking.summary.length ? <ul>{thinking.summary.map((line) => <li key={line}>{line}</li>)}</ul> : <p>Ainda não há um resumo para esta versão.</p>}
        {thinking.needsRebuild && <p role="status">Você mudou algo depois da última montagem. As instruções são montadas de novo na próxima mudança.</p>}
        <Button type="button" variant="outline" size="sm" aria-expanded={showFull} aria-controls={fullId} onClick={() => setShowFull(!showFull)}>
          {showFull ? "Esconder instruções completas" : "Ver instruções completas"}
        </Button>
        <div id={fullId} hidden={!showFull}>
          {showFull && (
            <>
              <p className="pensa-nota">Só para leitura. Para mudar, altere a resposta no chat ou no campo e o prompt é montado de novo.</p>
              <pre className="pensa-texto" tabIndex={0} aria-label="Instruções completas do agente, somente leitura">{thinking.fullText}</pre>
            </>
          )}
        </div>
      </section>

      <section className="pensa-card" aria-labelledby="pensa-versoes">
        <h2 id="pensa-versoes">Versões</h2>
        <ul className="pensa-versoes">
          {thinking.versions.map((item) => (
            <li key={item.version}>
              <span><strong>{item.label}</strong><small>{dateOf(item.createdAt)}</small></span>
              {item.current ? <span className="pensa-atual">Em uso</span> : (
                <ConfirmButton size="sm" variant="outline" disabled={feedback.saving}
                  confirm={{ title: "Voltar a esta versão?", description: "O agente passa a usar as instruções desta versão. Ela é copiada como uma versão nova (a mais recente), e as anteriores continuam guardadas.", confirmLabel: "Voltar a esta versão" }}
                  onConfirm={() => rollback(item.version)}>
                  Voltar a esta versão
                </ConfirmButton>
              )}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
