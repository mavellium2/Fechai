"use client";

import { useState, useTransition } from "react";
import type { PlanKey } from "@prisma/client";
import { planOf } from "@/modules/billing/plans";
import { Button } from "@/components/ui/button";
import { FormFeedback } from "@/components/ui/alert";
import type { ActionResult } from "@/components/ui/toast/types";
import { setTenantTeamLimits } from "../../actions";

type Key = "userLimitOverride" | "unitLimitOverride" | "whatsappNumberLimitOverride";

const FIELDS: { key: Key; label: string; plan: (planKey: PlanKey) => number }[] = [
  { key: "userLimitOverride", label: "Pessoas", plan: (key) => planOf(key).maxUsers },
  { key: "unitLimitOverride", label: "Unidades", plan: (key) => planOf(key).maxUnits },
  { key: "whatsappNumberLimitOverride", label: "Números", plan: (key) => planOf(key).maxWhatsappNumbers },
];

/**
 * Limites de equipe, unidades e números da conta (SEG-22). Valor igual ao do
 * plano não vira override: a conta volta a seguir o plano.
 */
export function TeamLimitsSection({ tenantId, planKey, overrides }: {
  tenantId: string;
  planKey: PlanKey;
  overrides: Record<Key, number | null>;
}) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  const initial = () => Object.fromEntries(FIELDS.map((f) => [f.key, String(overrides[f.key] ?? f.plan(planKey))])) as Record<Key, string>;
  const [inputs, setInputs] = useState<Record<Key, string>>(initial);

  const values = Object.fromEntries(FIELDS.map((f) => [f.key, Math.trunc(Number(inputs[f.key]))])) as Record<Key, number>;
  const invalid = FIELDS.some((f) => !Number.isInteger(values[f.key]) || values[f.key] < 1 || values[f.key] > 1000);
  const dirty = FIELDS.some((f) => inputs[f.key] !== String(overrides[f.key] ?? f.plan(planKey)));

  function save() {
    if (invalid) return;
    const next = Object.fromEntries(FIELDS.map((f) => [f.key, values[f.key] === f.plan(planKey) ? null : values[f.key]]));
    start(async () => setResult(await setTenantTeamLimits(tenantId, next)));
  }

  return (
    <section className="border-t border-white/10 pt-5">
      <p className="text-sm font-medium text-white/85">Equipe e estrutura</p>
      <p className="mt-1 text-sm text-white/50">
        Pessoas na equipe (convites em aberto contam), unidades ativas e números de WhatsApp conectados. Baixar o
        limite não desativa ninguém: só barra o próximo.
      </p>
      <div className="mt-2 flex flex-wrap items-end gap-3">
        {FIELDS.map((f) => (
          <label key={f.key} className="space-y-1">
            <span className="block font-mono text-micro uppercase tracking-wide text-white/55">
              {f.label} · plano {f.plan(planKey)}
            </span>
            <input
              type="number"
              min={1}
              max={1000}
              step={1}
              value={inputs[f.key]}
              disabled={pending}
              onChange={(e) => setInputs((prev) => ({ ...prev, [f.key]: e.target.value }))}
              className="w-24 rounded-control border border-white/10 bg-white/5 px-2 py-1.5 font-mono text-xs text-white focus:border-iris focus:outline-none focus-visible:ring-2 focus-visible:ring-iris"
            />
          </label>
        ))}
        {dirty && (
          <>
            <Button size="sm" loading={pending} loadingLabel="Salvando limites" disabled={invalid} onClick={save}>Salvar</Button>
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => setInputs(initial())}>Desfazer</Button>
          </>
        )}
      </div>
      {invalid && <p role="alert" className="mt-2 text-sm text-danger">Cada limite é um número inteiro de 1 a 1000.</p>}
      {result && <div className="mt-2"><FormFeedback error={result.ok ? null : result.error} info={result.ok ? result.info : null} /></div>}
    </section>
  );
}
