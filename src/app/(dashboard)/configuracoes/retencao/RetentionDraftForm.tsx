"use client";

import { useActionState } from "react";
import { FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useActionToast } from "@/components/ui/toast";
import {
  RETENTION_MAX_DAYS, RETENTION_MIN_DAYS, RETENTION_THRESHOLD_FIELDS, type RetentionThresholds,
} from "@/modules/privacy/retention-shape";
import { updateRetentionDraft } from "./actions";

const LABELS: Record<keyof RetentionThresholds, string> = {
  conversationDays: "Inatividade das conversas",
  audioDays: "Idade das referências de áudio",
  auditDays: "Idade dos eventos de auditoria",
};

export function RetentionDraftForm({ draft }: { draft: RetentionThresholds | null }) {
  const [state, submit, pending] = useActionState(updateRetentionDraft, null);
  useActionToast(state, pending, { entity: "prazos de simulação", action: "update" });
  return (
    <form action={submit} className="space-y-4">
      <div className="grid gap-4 md:grid-cols-3">
        {RETENTION_THRESHOLD_FIELDS.map((field) => (
          <Field key={field} label={LABELS[field]} htmlFor={field}>
            <Input id={field} name={field} type="number" inputMode="numeric"
              min={RETENTION_MIN_DAYS} max={RETENTION_MAX_DAYS} step={1}
              defaultValue={draft?.[field] ?? ""} placeholder="Dias" disabled={pending} />
          </Field>
        ))}
      </div>
      <FormFeedback error={state?.error} />
      <Button type="submit" loading={pending} variant="action">Salvar prazos de simulação</Button>
    </form>
  );
}
