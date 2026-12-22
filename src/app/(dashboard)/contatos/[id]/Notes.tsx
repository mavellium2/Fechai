"use client";

import { useActionState, useId, useState } from "react";
import { Trash2 } from "lucide-react";
import { FormFeedback } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-dialog";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { SelectMenu } from "@/components/ui/select-menu";
import { displayName } from "@/lib/format";
import { useActionToast, useSaveFeedback } from "@/components/ui/toast";
import { UnsavedForm } from "@/components/ui/unsaved-changes";
import { NOTE_MAX } from "@/modules/contacts/note-limits";
import { addContactNote, removeContactNote } from "../actions";

export function NoteForm({ leadId, patients = [] }: { leadId: string; patients?: string[] }) {
  const [patient, setPatient] = useState("");
  const [state, formAction, pending] = useActionState(addContactNote, null);
  useActionToast(state, pending, { entity: "anotação", action: "create", gender: "f" });
  const id = useId();

  return (
    <UnsavedForm label="Nova anotação" result={state} action={formAction} resetOnSuccess className="space-y-3">
      <input type="hidden" name="leadId" value={leadId} />
      <Field label="Nova anotação" htmlFor={id}>
        <Textarea id={id} name="text" maxLength={NOTE_MAX} required placeholder="Ex.: ligou pedindo para remarcar; prefere falar à tarde." />
      </Field>
      <p className="text-xs text-white/55">A anotação fica visível para a equipe.</p>
      <FormFeedback error={state?.error} />
      <div className="flex flex-wrap items-center justify-end gap-3">
        {patients.length > 0 && (
          <SelectMenu name="patientName" accent="signal" size="sm" label="Sobre quem é a anotação" value={patient} onChange={setPatient}
            options={[{ value: "", label: "Sobre o número" }, ...patients.map((name) => ({ value: name, label: displayName(name) }))]} />
        )}
        <Button type="submit" variant="soft" size="sm" loading={pending} loadingLabel="Salvando anotação">Salvar anotação</Button>
      </div>
    </UnsavedForm>
  );
}

export function RemoveNote({ leadId, noteId }: { leadId: string; noteId: string }) {
  const { run } = useSaveFeedback({ entity: "anotação", action: "delete", gender: "f" });
  return (
    <ConfirmButton
      variant="ghost"
      size="sm"
      aria-label="Apagar anotação"
      confirm={{ title: "Apagar anotação", description: "A anotação sai do histórico deste contato e não volta.", confirmLabel: "Apagar", tone: "danger" }}
      onConfirm={async () => { await run(() => removeContactNote(leadId, noteId)); }}
    >
      <Trash2 size={14} aria-hidden />
    </ConfirmButton>
  );
}
