"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormFeedback } from "@/components/ui/alert";
import { Modal } from "@/components/ui/modal";
import { useActionToast } from "@/components/ui/toast";
import { UnsavedForm, useUnsavedNavigation } from "@/components/ui/unsaved-changes";
import { ContactProfileFields } from "@/components/contacts/ContactProfileFields";
import type { ContactProfileData } from "@/modules/crm/contact-profile-shape";
import { saveContactProfile } from "./actions";

/**
 * Edição dos dados do contato pela tela de Contatos. O formulário só monta
 * quando o diálogo abre: a lista pode ter centenas de contatos.
 */
export function EditContactDialog({ leadId, data }: { leadId: string; data: ContactProfileData }) {
  const [open, setOpen] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const confirmNavigation = useUnsavedNavigation();
  const close = () => confirmNavigation(() => setOpen(false), body.current);
  return (
    <>
      <Button type="button" variant="ghost" size="sm" aria-haspopup="dialog" onClick={() => setOpen(true)}
        aria-label={`Editar contato ${data.name || data.phone}`}>
        <Pencil size={14} aria-hidden />
        Editar
      </Button>
      <Modal open={open} onClose={close} title="Editar contato" description="O que você salvar aqui vale no painel e para o agente. O original do WhatsApp fica guardado.">
        <div ref={body}>
          {open && <EditContactForm leadId={leadId} data={data} onCancel={close} onDone={() => setOpen(false)} />}
        </div>
      </Modal>
    </>
  );
}

function EditContactForm({ leadId, data, onCancel, onDone }: { leadId: string; data: ContactProfileData; onCancel: () => void; onDone: () => void }) {
  const [state, formAction, pending] = useActionState(saveContactProfile, null);
  useActionToast(state, pending, { entity: "contato", action: "update" });

  useEffect(() => {
    if (state?.ok) onDone();
    // Só o resultado do envio fecha o modal; `onDone` muda a cada render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  return (
    <UnsavedForm label="Editar contato" result={state} action={formAction} className="space-y-4">
      <input type="hidden" name="leadId" value={leadId} />
      <ContactProfileFields idPrefix={`editar-contato-${leadId}`} data={data} />
      <FormFeedback error={state?.error} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={pending}>Cancelar</Button>
        <Button type="submit" variant="soft" size="sm" loading={pending} loadingLabel="Salvando contato">Salvar</Button>
      </div>
    </UnsavedForm>
  );
}
