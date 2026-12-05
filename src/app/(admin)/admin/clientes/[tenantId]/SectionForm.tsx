"use client";

import { useRef, useState } from "react";
import { FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useSaveFeedback } from "@/components/ui/toast";
import { useUnsavedChanges } from "@/components/ui/unsaved-changes";
import { LastChange, type HistoryEntry } from "./HistoryModal";

export type { HistoryEntry };

/** Uma seção do perfil: formulário, aviso de alteração não salva, quem mexeu por último e o histórico. */
export function SectionForm({ title, values, history, save, children }: {
  title: string;
  /** O que está na tela; comparado com o que foi salvo. */
  values: unknown;
  history: HistoryEntry[];
  save: () => Promise<{ ok: true; info?: string } | { ok: false; error: string }>;
  children: React.ReactNode;
}) {
  const feedback = useSaveFeedback({ entity: "perfil" });
  const ref = useRef<HTMLFormElement>(null);
  const current = JSON.stringify(values);
  const [saved, setSaved] = useState(current);
  const [error, setError] = useState<string | null>(null);

  async function persist() {
    setError(null);
    const sent = current;
    const result = await feedback.run(save);
    if (result.ok) setSaved(sent);
    else setError("error" in result && typeof result.error === "string" ? result.error : "Não foi possível salvar.");
    return result;
  }
  useUnsavedChanges(current !== saved, title, ref, persist);

  return (
    <>
      <form ref={ref} aria-label={title} onSubmit={(event) => { event.preventDefault(); void persist(); }} className="space-y-4">
        {children}
        <FormFeedback error={error} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <LastChange title={title} history={history} />
          <Button type="submit" variant="soft" loading={feedback.saving}>Salvar alterações</Button>
        </div>
      </form>
    </>
  );
}
