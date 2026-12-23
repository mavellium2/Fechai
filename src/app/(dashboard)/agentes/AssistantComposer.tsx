"use client";

import { useRef, useState, type RefObject } from "react";
import type { Attachment } from "@/modules/agent-assistant/chat/attachment";

/** Arquivo anexado e estado da voz no campo de mensagem do assistente. */
export function useComposerExtras(input: RefObject<HTMLTextAreaElement | null>, setError: (message: string) => void) {
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [reading, setReading] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  async function attach(file: File) {
    setError(""); setReading(true);
    try {
      const form = new FormData();
      form.set("file", file);
      const res = await fetch("/api/assistente/arquivo", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error ?? "Não consegui ler o arquivo.");
      setAttachment({ name: data.name, text: data.text });
      input.current?.focus();
    } catch {
      setError("Não consegui enviar o arquivo. Confira a conexão.");
    } finally {
      setReading(false);
    }
  }

  return { attachment, setAttachment, reading, voiceBusy, setVoiceBusy, picker, attach };
}
