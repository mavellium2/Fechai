"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, TriangleAlert, XCircle } from "lucide-react";
import { testAiModel, type AiTestResult } from "@/app/(admin)/ai-actions";
import { providerLabel } from "./provider-labels";

/**
 * Prova quem atende de verdade: faz uma chamada pela mesma cadeia do
 * orquestrador, porque o primeiro pode estar sem cota e uma reserva responder em
 * silêncio. Usa sempre a ordem salva.
 */
export function useModelTest() {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<AiTestResult | null>(null);

  function run() {
    setResult(null);
    start(async () => setResult(await testAiModel()));
  }

  return { pending, result, run };
}

export function TestResult({ result }: { result: AiTestResult }) {
  if (!result.ok) {
    return (
      <div role="status" className="rounded-control border border-danger/40 bg-danger/10 p-4">
        <p className="flex items-center gap-2 font-medium text-white">
          <XCircle size={16} aria-hidden className="shrink-0 text-danger" />
          Nenhum modelo respondeu
        </p>
        <p className="mt-1 wrap-anywhere text-sm text-white/70">{result.error}</p>
      </div>
    );
  }

  const details = [
    `${result.latencyMs} ms`,
    result.tokens !== undefined && `${result.tokens} tokens`,
    // Com várias chaves do mesmo provedor, saber QUAL respondeu é metade da resposta.
    result.credentialLabel && `chave ${result.credentialLabel}`,
    result.model,
  ].filter(Boolean);

  return (
    <div role="status" className={`rounded-control border p-4 ${result.usedFallback ? "border-warn/40 bg-warn/10" : "border-success/40 bg-success/10"}`}>
      <p className="flex items-start gap-2 font-medium text-white">
        {result.usedFallback
          ? <TriangleAlert size={16} aria-hidden className="mt-1 shrink-0 text-warn" />
          : <CheckCircle2 size={16} aria-hidden className="mt-1 shrink-0 text-success" />}
        {result.modelLabel} respondeu ({providerLabel(result.provider ?? "")})
      </p>
      {/* Quando quem responde não é quem está configurado, isso precisa aparecer. */}
      {result.usedFallback && (
        <p className="mt-1 text-sm text-white/80">
          O primeiro não respondeu e uma reserva assumiu. É ela que está falando com os leads agora.
        </p>
      )}
      <p className="mt-2 wrap-anywhere text-sm tabular-nums text-white/70">{details.join(" · ")}</p>
      {/* A identidade vem do SDK, não do texto: já houve modelo dizendo ser outro. */}
      {result.reply && <p className="mt-1 wrap-anywhere text-sm text-white/60">Texto recebido: “{result.reply}”</p>}
    </div>
  );
}
