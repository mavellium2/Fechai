"use client";

import { useId, useRef, useState, useTransition } from "react";
import { Send } from "lucide-react";
import posthog from "posthog-js";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { FormFeedback } from "@/components/ui/alert";
import { Modal } from "@/components/ui/modal";
import { phoneLabel } from "@/lib/format";
import { sendMessageToContact } from "./actions";

const MESSAGE_LIMIT = 4096;

export type ContactRef = { id: string; name: string; phone: string; isSandbox: boolean };

/**
 * Envio manual de mensagem para o WhatsApp de um contato. Reusa a mesma server
 * action do painel — o envio real acontece pela Evolution API e a mensagem fica
 * registrada na conversa em /conversas.
 */
export function SendMessageDialog({
  contact,
  canSend,
  iconOnly = false,
  primaryLabel,
}: {
  contact: ContactRef;
  canSend: boolean;
  /** Só o ícone, para linhas de lista. */
  iconOnly?: boolean;
  /** Quando é a ação principal da tela, com este rótulo. */
  primaryLabel?: string;
}) {
  const [visible, setVisible] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const textId = useId();
  const [length, setLength] = useState(0);
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; error?: string; info?: string } | null>(null);

  const name = contact.name || contact.phone;

  function open() {
    setResult(null);
    setVisible(true);
  }

  function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const text = textRef.current?.value.trim();
    if (!text || pending) return;
    setResult(null);
    start(async () => {
      const res = await sendMessageToContact(contact.id, text);
      setResult(res);
      if (res.ok) {
        posthog.capture("manual_message_sent", { channel: "whatsapp" });
        if (textRef.current) textRef.current.value = "";
      }
    });
  }

  const disabled = !canSend || contact.isSandbox || pending;
  const disabledTitle = contact.isSandbox
    ? "Contato de teste — envie para um WhatsApp real"
    : !canSend
      ? "Conecte o WhatsApp na tela WhatsApp antes de enviar"
      : undefined;

  return (
    <>
      <Button
        type="button"
        variant={primaryLabel ? "cta" : iconOnly ? "action" : "outline"}
        size={iconOnly ? "icon" : primaryLabel ? "default" : "sm"}
        className={primaryLabel ? "min-h-11 text-ink" : undefined}
        disabled={disabled}
        title={disabledTitle ?? (iconOnly ? "Enviar mensagem" : undefined)}
        aria-label={iconOnly ? `Enviar mensagem para ${name}` : undefined}
        onClick={open}
      >
        <Send size={14} aria-hidden />
        {!iconOnly && (primaryLabel ?? "Enviar mensagem")}
      </Button>

      {/* O formulário fica montado: fechar sem enviar não perde o rascunho. */}
      <Modal open={visible} onClose={() => setVisible(false)} title={`Mensagem para ${name}`} description={phoneLabel(contact.phone)}>
        <form onSubmit={send} className="space-y-4">
          <Field label="Mensagem" htmlFor={textId}>
            <Textarea
              id={textId}
              ref={textRef}
              name="text"
              autoFocus
              maxLength={MESSAGE_LIMIT}
              placeholder="Escreva a mensagem que será enviada para o WhatsApp do contato..."
              onChange={(e) => setLength(e.target.value.length)}
            />
          </Field>
          <p className="text-right font-mono text-micro text-white/40">{length}/{MESSAGE_LIMIT}</p>

          <FormFeedback error={result?.error} info={result?.ok ? result.info : undefined} />

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setVisible(false)}
              disabled={pending}
            >
              Cancelar
            </Button>
            <Button type="submit" variant="soft" size="sm" loading={pending} loadingLabel="Enviando mensagem">
              Enviar
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
