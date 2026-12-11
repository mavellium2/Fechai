"use client";

import { useId, useState } from "react";
import { Paperclip } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoadingDots } from "@/components/ui/loading-dots";
import type { StageProps } from "./types";

const MAX_BYTES = 10 * 1024 * 1024;

/** Atalho discreto para preencher a ficha a partir de site, PDF ou foto. */
export function SourcesStage({ onProfile, onMessage }: StageProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send(body: BodyInit, headers?: HeadersInit) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/onboarding/sources", { method: "POST", headers, body });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error ?? "Não foi possível ler. Tente de novo.");
      onProfile(data.profile);
      onMessage(data.message);
      setUrl("");
      setOpen(false);
    } catch {
      setError("Sem conexão. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  function sendFile(input: HTMLInputElement) {
    const file = input.files?.[0];
    // Permite escolher o mesmo arquivo de novo depois de um erro.
    input.value = "";
    if (!file) return;
    if (file.size > MAX_BYTES) return setError("O arquivo passa de 10 MB. Mande uma versão menor.");
    const form = new FormData();
    form.set("file", file);
    void send(form);
  }

  if (!open) {
    return (
      <Button type="button" size="sm" variant="ghost" className="text-neutral" onClick={() => setOpen(true)}>
        <Paperclip aria-hidden className="size-4" />
        Tenho um site, PDF ou foto
      </Button>
    );
  }

  return (
    <div className="space-y-3 rounded-xl border border-ink/10 bg-white p-4">
      <p className="text-sm text-neutral">
        Mande o site da clínica, uma tabela de serviços ou uma foto. Preencho o que estiver vazio na ficha e você confere.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void send(JSON.stringify({ url }), { "Content-Type": "application/json" });
        }}
      >
        <label htmlFor={`${id}-url`} className="mb-1 block text-sm font-medium text-ink">Link do site</label>
        <div className="flex gap-2">
          <Input id={`${id}-url`} inputMode="url" autoComplete="url" placeholder="www.suaclinica.com.br" maxLength={500} value={url} disabled={busy} onChange={(e) => setUrl(e.target.value)} />
          <Button type="submit" variant="outline" disabled={busy || url.trim().length < 4}>Ler site</Button>
        </div>
      </form>
      <div>
        <label htmlFor={`${id}-file`} className="mb-1 block text-sm font-medium text-ink">Ou um PDF ou foto (até 10 MB)</label>
        <input
          id={`${id}-file`}
          type="file"
          accept="application/pdf,image/png,image/jpeg,image/webp"
          disabled={busy}
          onChange={(e) => sendFile(e.currentTarget)}
          className="block w-full text-sm text-neutral file:mr-3 file:rounded-control file:border file:border-ink/15 file:bg-white file:px-3 file:py-1 file:text-sm file:font-medium file:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris disabled:opacity-50"
        />
      </div>
      {busy && (
        <p role="status" className="flex items-center gap-2 text-sm text-neutral">
          <LoadingDots label={null} />
          Lendo o material. Pode levar um minuto; enquanto isso, siga a conversa.
        </p>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => { setOpen(false); setError(""); }}>Fechar</Button>
    </div>
  );
}
