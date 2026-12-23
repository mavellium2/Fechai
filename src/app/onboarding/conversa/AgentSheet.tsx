"use client";

import { Check, Pencil } from "lucide-react";
import { agentCountLabel, agentPlan } from "@/modules/agent-profile/agent-plan";
import {
  discoveryFields,
  fixedLimitOf,
  formatFieldValue,
  isRequired,
  type FieldKey,
  type ProfileView,
} from "@/modules/agent-profile/fields";
import { FieldEditor } from "./FieldEditor";

/** A ficha do agente: preenche ao vivo e cada campo abre para correção. */
export function AgentSheet({
  profile,
  agentLimit,
  editing,
  fresh,
  onEdit,
  onSaved,
  onConfirm,
}: {
  profile: ProfileView;
  /** Quantos agentes o plano da conta permite. */
  agentLimit: number;
  editing: FieldKey | null;
  /** Campo que a IA acabou de gravar. */
  fresh: FieldKey | null;
  onEdit: (field: FieldKey | null) => void;
  onSaved: (profile: ProfileView) => void;
  onConfirm: (field: FieldKey) => void;
}) {
  const fields = discoveryFields(profile.niche).filter((f) => !f.requiredWhen || isRequired(f, profile.values));
  const fixedLimit = fixedLimitOf(profile.niche);
  const plan = agentPlan(profile.values, agentLimit);

  return (
    <div className="space-y-4">
      <h2 className="font-display text-xl font-semibold text-ink">Seu negócio</h2>
      {plan && (
        <section aria-label="Quantos agentes" className="rounded-xl border border-iris/25 bg-iris/10 p-4">
          <p className="text-sm font-medium text-ink">Você precisa de {agentCountLabel(plan)}</p>
          <ul className="mt-2 space-y-1">
            {plan.agents.map((agent) => (
              <li key={agent.name} className="text-sm text-ink">
                <span className="font-medium">{agent.name}.</span> {agent.reason}
              </li>
            ))}
          </ul>
          {plan.overLimit > 0 && <p className="mt-2 text-xs text-neutral">Seu plano atual permite {agentLimit}.</p>}
          {plan.agents.length > 1 && <p className="mt-2 text-xs text-neutral">Abaixo, a ficha do principal. Os outros você configura depois.</p>}
        </section>
      )}
      <ul className="divide-y divide-ink/10 overflow-hidden rounded-xl border border-ink/10 bg-white">
        {fields.map((field) => {
          const text = formatFieldValue(field, profile.values[field.key]);
          const pending = profile.unconfirmed.includes(field.key);
          return (
            <li key={field.key} data-field={field.key} className={fresh === field.key ? "bg-success/10 p-4 transition-colors" : "p-4 transition-colors"}>
              {editing === field.key ? (
                <FieldEditor field={field} value={profile.values[field.key]} onSaved={onSaved} onCancel={() => onEdit(null)} />
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onEdit(field.key)}
                    className="group flex w-full items-start justify-between gap-3 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris"
                  >
                    <span className="min-w-0">
                      <span className="block text-xs font-medium text-neutral">
                        {field.label}
                        {!isRequired(field, profile.values) && " (opcional)"}
                      </span>
                      <span className={text ? "block break-words text-sm text-ink" : "block text-sm text-neutral"}>{text || "Ainda não preenchido"}</span>
                    </span>
                    {text && !pending ? (
                      <Check aria-label="Preenchido" className="size-4 shrink-0 text-success" />
                    ) : (
                      <Pencil aria-hidden className="size-4 shrink-0 text-neutral group-hover:text-iris" />
                    )}
                  </button>
                  {pending && (
                    <p className="mt-2 flex items-center gap-3 text-xs">
                      <span className="rounded bg-warn/15 px-2 py-1 font-medium text-ink">A confirmar</span>
                      <button type="button" onClick={() => onConfirm(field.key)} className="font-medium text-iris underline">
                        Está certo
                      </button>
                    </p>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>
      {fixedLimit && <p className="text-xs text-neutral">Limite fixo: {fixedLimit}</p>}
    </div>
  );
}
