"use client";

import { useEffect, useRef } from "react";
import { ArrowLeft, Copy, RotateCcw } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { AdminAgentFleetItem, AdminDestinationTenant } from "@/modules/agent-intelligence/types";
import { CloneContentStep } from "./CloneContentStep";
import { CloneDone, CloneReviewStep } from "./CloneReviewStep";
import { CloneRouteStep } from "./CloneRouteStep";
import { CLONE_STEPS, CloneStepper } from "./CloneStepper";
import { useCloneStudio, type CloneStudioState } from "./useCloneStudio";

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** O que falta para avançar, em texto: botão desligado sem motivo não ajuda ninguém. */
function missing(studio: CloneStudioState, hasSource: boolean): string | null {
  if (!hasSource) return "Escolha o agente que será copiado.";
  if (!studio.destination) return "Escolha a empresa de destino.";
  if (studio.destination.used >= studio.destination.limit) return "A empresa de destino não tem vaga de agente no plano.";
  if (studio.loadError) return "A configuração do agente não foi lida.";
  if (studio.step !== "route" && studio.selection.items.length === 0) return "Marque pelo menos um item para copiar.";
  return null;
}

function ActionBar({ studio, blocked }: { studio: CloneStudioState; blocked: string | null }) {
  const index = CLONE_STEPS.findIndex((item) => item.id === studio.step);
  const last = studio.step === "review";
  const { items, documentIds } = studio.selection;
  const summary = `${plural(items.filter((id) => id !== "knowledge.reusableDocs").length, "item", "itens")} e ${plural(documentIds.length, "documento", "documentos")}`;
  return (
    <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 rounded-surface border border-ink/10 bg-white px-4 py-3 panel:border-white/10 panel:bg-ink">
      {index > 0 && <Button type="button" variant="action" disabled={studio.submitting} onClick={() => studio.setStep(CLONE_STEPS[index - 1].id)}><ArrowLeft size={16} aria-hidden />Voltar</Button>}
      <p role="status" className="order-first w-full text-sm empty:hidden sm:order-none sm:w-auto sm:min-w-0 sm:flex-1 text-neutral panel:text-white/65">{blocked ?? (studio.step === "route" ? "" : summary)}</p>
      {last ? (
        <Button type="button" variant="cta" className="ml-auto text-ink" disabled={Boolean(blocked)} loading={studio.submitting} loadingLabel="Criando a cópia" onClick={() => void studio.submit()}><Copy size={16} aria-hidden />Criar cópia</Button>
      ) : (
        <Button type="button" variant="cta" className="ml-auto text-ink" disabled={Boolean(blocked) || studio.loading} onClick={() => studio.setStep(CLONE_STEPS[index + 1].id)}>Continuar</Button>
      )}
    </div>
  );
}

/** Cópia em três passos: de onde para onde, o que vai e revisão. */
export function CloneStudio({
  agents, destinations, sourceAgentId, onSelectSource, onDone,
}: {
  agents: AdminAgentFleetItem[]; destinations: AdminDestinationTenant[]; sourceAgentId: string | null;
  onSelectSource: (agentId: string) => void; onDone: () => void;
}) {
  const source = agents.find((agent) => agent.id === sourceAgentId);
  const studio = useCloneStudio(source, destinations);
  const { step, blueprint, destination } = studio;
  const top = useRef<HTMLDivElement>(null);
  const previous = useRef(step);

  // Trocar de passo leva ao começo dele, senão a pessoa cai no meio da tela.
  useEffect(() => {
    if (previous.current === step) return;
    previous.current = step;
    top.current?.focus({ preventScroll: true });
    top.current?.scrollIntoView({ block: "start" });
  }, [step]);

  if (studio.result?.ok) return <CloneDone studio={studio} destinationName={destination?.label ?? "outra empresa"} onHistory={onDone} />;

  return (
    <div ref={top} tabIndex={-1} className="scroll-mt-4 space-y-6 focus:outline-none">
      <CloneStepper step={step} onBack={studio.setStep} />
      {studio.loadError && (
        <Alert tone="danger">
          <p>{studio.loadError}</p>
          <Button type="button" size="sm" variant="action" className="mt-3" onClick={studio.retry}><RotateCcw size={14} aria-hidden />Tentar de novo</Button>
        </Alert>
      )}
      {step === "route" && <CloneRouteStep studio={studio} source={source} agents={agents} destinations={destinations} onSelectSource={onSelectSource} />}
      {step !== "route" && studio.loading && (
        <div role="status" aria-label="Lendo a configuração do agente" className="space-y-3">{[0, 1, 2, 3].map((n) => <Skeleton key={n} className="h-16 w-full rounded-surface" />)}</div>
      )}
      {step === "content" && blueprint && <CloneContentStep studio={studio} blueprint={blueprint} sameTenant={destination?.id === source?.tenantId} />}
      {step === "review" && blueprint && destination && <CloneReviewStep studio={studio} blueprint={blueprint} destination={destination} />}
      <ActionBar studio={studio} blocked={missing(studio, Boolean(source))} />
    </div>
  );
}
