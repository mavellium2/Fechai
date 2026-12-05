"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { FormFeedback } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { SelectMenu } from "@/components/ui/select-menu";
import { useSaveFeedback } from "@/components/ui/toast";
import type { Completeness } from "@/modules/client-profile/completeness";
import type { MavelliumPerson } from "@/modules/client-profile/summary-service";
import { saveOwnerAction } from "./actions";
import { LastChange, type HistoryEntry } from "./HistoryModal";
import { ProfileProgress } from "./ProfileProgress";

type Props = { tenantId: string; base: string; ownerId: string | null; mavellium: MavelliumPerson[]; progress: Completeness; history: HistoryEntry[] };

/** O que ainda falta saber sobre o cliente, e quem na Mavellium responde por ele. */
export function CompletenessPanel({ tenantId, base, ownerId, mavellium, progress, history }: Props) {
  const id = useId();
  const feedback = useSaveFeedback({ entity: "responsável" });
  const [error, setError] = useState<string | null>(null);

  async function saveOwner(next: string) {
    setError(null);
    const result = await feedback.run(() => saveOwnerAction(tenantId, next));
    if (!result.ok) setError("error" in result && typeof result.error === "string" ? result.error : "Não foi possível salvar.");
  }

  return (
    <div className="space-y-6">
      <section className="space-y-3 border-b border-white/10 pb-5">
        <Field label="Responsável na Mavellium" htmlFor={`${id}-owner-menu`} labelId={`${id}-owner`} className="max-w-sm">
          <SelectMenu label="Responsável na Mavellium" labelledBy={`${id}-owner`} value={ownerId ?? ""} className="w-full"
            options={[{ value: "", label: "Ninguém definido" }, ...mavellium.map((person) => ({ value: person.id, label: person.name }))]}
            onChange={(next) => void saveOwner(next)} />
        </Field>
        <LastChange title="Responsável" history={history} />
        <FormFeedback error={error} />
      </section>

      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-white">Perfil preenchido</h3>
        <ProfileProgress percent={progress.percent} />
        <ul className="space-y-3">
          {progress.sections.filter((section) => section.missing.length).map((section) => (
            <li key={section.param} className="text-sm">
              <p className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-white">{section.title}</span>
                <span className="text-xs text-white/55">{section.total - section.missing.length} de {section.total}</span>
                {section.param !== "preenchimento" && <Link href={`${base}?secao=${section.param}`} className="text-xs text-white/70 underline">Preencher</Link>}
              </p>
              <p className="mt-1 text-white/60">Falta: {section.missing.join(", ")}.</p>
            </li>
          ))}
          {!progress.missing && <li className="text-sm text-white/70">Nada faltando.</li>}
        </ul>
      </section>
    </div>
  );
}
