"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { discoveryFields, formatFieldValue } from "@/modules/agent-profile/fields";
import type { StageProps } from "./types";

/** Descoberta completa: o cliente confere o que contou e segue para criar o primeiro agente. */
export function ReviewStage({ profile }: StageProps) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const items = discoveryFields(profile.niche).flatMap((field) => {
    const value = formatFieldValue(field, profile.values[field.key]);
    return value ? [{ label: field.label, value }] : [];
  });

  async function finish() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/onboarding/agent", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error ?? "Não foi possível concluir. Tente de novo.");
      router.push("/primeiro-agente");
    } catch {
      setError("Sem conexão. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Resumo do negócio" className="space-y-4 rounded-xl border border-ink/10 bg-white p-4">
      <h2 className="font-display text-xl font-semibold text-ink">Já conheço o seu negócio</h2>
      <dl className="space-y-2">
        {items.map((item) => (
          <div key={item.label}>
            <dt className="text-xs font-medium text-neutral">{item.label}</dt>
            <dd className="break-words text-sm text-ink">{item.value}</dd>
          </div>
        ))}
      </dl>
      <Alert>Está certo? Para corrigir, clique no campo ao lado. No próximo passo você cria o seu primeiro agente conversando: serviços, preços, horários e o resto.</Alert>
      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="button" variant="cta" loading={busy} loadingLabel="Concluindo" onClick={finish}>
        Criar meu primeiro agente
      </Button>
    </section>
  );
}
