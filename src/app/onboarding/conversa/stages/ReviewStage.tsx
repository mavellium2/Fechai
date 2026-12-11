"use client";

import { useEffect, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { LoadingDots } from "@/components/ui/loading-dots";
import type { AgentSummary } from "@/modules/onboarding-chat/agent-config";
import type { StageProps } from "./types";

/** Ficha completa: o cliente confere o comportamento e cria o agente. */
export function ReviewStage({ profile, onStatus }: StageProps) {
  const [summary, setSummary] = useState<AgentSummary | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Correção na ficha enquanto o resumo está na tela pede um resumo novo.
  const version = JSON.stringify([profile.values, profile.unconfirmed]);

  useEffect(() => {
    let stale = false;
    (async () => {
      try {
        const res = await fetch("/api/onboarding/agent");
        const data = await res.json().catch(() => ({}));
        if (stale) return;
        if (!res.ok) return setError(data.error ?? "Não foi possível montar o resumo.");
        setSummary(data.summary);
        setError("");
      } catch {
        if (!stale) setError("Sem conexão. Tente de novo.");
      }
    })();
    return () => { stale = true; };
  }, [version, attempt]);

  async function create() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/onboarding/agent", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error ?? "Não foi possível criar o agente. Tente de novo.");
      onStatus("testando");
    } catch {
      setError("Sem conexão. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Resumo do agente" className="space-y-4 rounded-xl border border-ink/10 bg-white p-4">
      <h2 className="font-display text-xl font-semibold text-ink">É assim que seu agente vai funcionar</h2>

      {!summary && !error && <LoadingDots label="Montando o resumo" />}

      {summary && (
        <>
          <dl className="space-y-2">
            {summary.items.map((item) => (
              <div key={item.label}>
                <dt className="text-xs font-medium text-neutral">{item.label}</dt>
                <dd className="break-words text-sm text-ink">{item.value}</dd>
              </div>
            ))}
          </dl>

          <div>
            <h3 className="text-sm font-medium text-ink">O que ele faz sozinho</h3>
            {summary.abilities.length ? (
              <ul className="mt-2 space-y-2">
                {summary.abilities.map((ability) => (
                  <li key={ability.label} className="text-sm text-ink">
                    <span className="font-medium">{ability.label}.</span> {ability.description}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-neutral">Só responde às dúvidas.</p>
            )}
          </div>

          {summary.leftOut.length > 0 && (
            <div>
              <h3 className="text-sm font-medium text-ink">Ficou de fora por enquanto</h3>
              <ul className="mt-2 space-y-2">
                {summary.leftOut.map((item) => (
                  <li key={`${item.label}-${item.reason}`} className="text-sm text-neutral">
                    <span className="font-medium text-ink">{item.label}.</span> {item.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <Alert>
            <ul className="space-y-1">
              {summary.notices.map((notice) => <li key={notice}>{notice}</li>)}
            </ul>
          </Alert>

          {summary.missing.length > 0 && <Alert tone="warn">Falta preencher ou confirmar: {summary.missing.join(", ")}.</Alert>}
        </>
      )}

      {error && <Alert tone="danger">{error}</Alert>}

      {summary ? (
        <Button type="button" variant="cta" loading={busy} loadingLabel="Criando o agente" disabled={summary.missing.length > 0} onClick={create}>
          Criar meu agente
        </Button>
      ) : (
        error && <Button type="button" variant="outline" onClick={() => { setError(""); setAttempt((n) => n + 1); }}>Tentar de novo</Button>
      )}
    </section>
  );
}
