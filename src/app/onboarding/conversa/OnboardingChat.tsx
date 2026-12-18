"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoadingDots } from "@/components/ui/loading-dots";
import { cn } from "@/lib/utils";
import { fieldByKey, type FieldKey, type ProfileView } from "@/modules/agent-profile/fields";
import type { ChatMessage, SessionState } from "@/modules/onboarding-chat/session";
import type { TurnEvent } from "@/modules/onboarding-chat/turn";
import { AgentSheet } from "./AgentSheet";
import { AudioInput } from "./AudioInput";
import { composeAnswer } from "@/modules/onboarding-chat/composer";
import { ClinicorpConnect } from "./ClinicorpConnect";
import { FieldEditor } from "./FieldEditor";
import { ReviewStage } from "./stages/ReviewStage";
import { SourcesStage } from "./stages/SourcesStage";
import { TestStage } from "./stages/TestStage";
import { WhatsappStage } from "./stages/WhatsappStage";

/** Lê o SSE da resposta, um evento por bloco `data:`. */
async function readEvents(response: Response, onEvent: (event: TurnEvent) => void) {
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += value;
    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() ?? "";
    for (const block of blocks) {
      if (block.startsWith("data: ")) onEvent(JSON.parse(block.slice(6)) as TurnEvent);
    }
  }
}

export function OnboardingChat(initial: SessionState) {
  const [messages, setMessages] = useState<ChatMessage[]>(initial.messages);
  const [profile, setProfile] = useState<ProfileView>(initial.profile);
  const [draft, setDraft] = useState("");
  /** Nulo = o cliente ainda não mexeu nos botões desta pergunta. */
  const [toggled, setPicked] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [audioBusy, setAudioBusy] = useState(false);
  const [connected, setConnected] = useState(initial.clinicorpConnected);
  const [importing, setImporting] = useState(false);
  const [status, setStatus] = useState(initial.status);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<FieldKey | null>(null);
  const [inChat, setInChat] = useState<FieldKey | null>(null);
  const [fresh, setFresh] = useState<FieldKey | null>(null);
  const [tab, setTab] = useState<"chat" | "sheet">("chat");
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages, busy, inChat, status]);

  async function send(text: string) {
    const content = text.trim();
    if (!content || busy || audioBusy) return;
    if (content.length > 2000) return setError("As opções e a resposta juntas podem ter até 2.000 caracteres.");
    setBusy(true);
    setError("");
    setDraft("");
    setPicked(null);
    setInChat(null);
    const optimistic: ChatMessage = { id: `local-${messages.length}`, role: "user", content, options: null };
    setMessages((current) => [...current, optimistic]);

    try {
      const res = await fetch(`/api/onboarding/sessions/${initial.sessionId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: content }),
      });
      if (!res.ok || !res.body) {
        // Recusada antes de entrar na conversa: devolve o texto para o campo.
        const data = await res.json().catch(() => ({}));
        setMessages((current) => current.filter((m) => m.id !== optimistic.id));
        setDraft(draft || (picked.length ? "" : content));
        setPicked(toggled);
        return setError(data.error ?? "Não foi possível enviar. Tente de novo.");
      }
      await readEvents(res, (event) => {
        if (event.type === "profile.updated") {
          setProfile(event.profile);
          setFresh(event.field);
        } else if (event.type === "message") setMessages((current) => [...current, event.message]);
        else if (event.type === "form_field") setInChat(event.field);
        else setError(event.message);
      });
    } catch {
      setError("A conexão caiu. Recarregue a página para ver o que já foi salvo.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmField(field: FieldKey) {
    const res = await fetch("/api/agent-profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ field, value: profile.values[field] }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) setProfile(data.profile);
    else setError(data.error ?? "Não foi possível confirmar.");
  }

  async function importAgain() {
    setImporting(true);
    setError("");
    try {
      const res = await fetch("/api/onboarding/clinicorp", { method: "PUT" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error ?? "Não foi possível ler o Clinicorp.");
      setMessages((current) => [...current, data.message]);
      setPicked(null);
      setProfile(data.profile);
      setTab("chat");
    } catch {
      setError("Sem conexão. Tente de novo.");
    } finally {
      setImporting(false);
    }
  }

  const stage = {
    profile,
    status,
    onStatus: setStatus,
    onProfile: setProfile,
    onMessage: (message: ChatMessage) => setMessages((current) => [...current, message]),
  };

  const last = messages.at(-1);
  const options = !busy && last?.role === "assistant" ? last.options : null;
  const picked = options?.multiple ? (toggled ?? options.selected ?? []).filter(item => options.items.includes(item)) : [];
  const answer = composeAnswer(picked, draft);
  const asked = inChat ? fieldByKey(inChat, profile.niche) : null;
  const tabClass = (active: boolean) =>
    cn("flex-1 border-b-2 py-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris", active ? "border-iris text-iris" : "border-transparent text-neutral");

  return (
    <main className="flex h-dvh flex-col bg-paper">
      <header className="border-b border-ink/10 bg-white px-4 py-3">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-xl font-semibold text-ink">Configurar o agente</h1>
          <Link href="/onboarding?modo=passos" className="text-sm font-medium text-iris underline">Prefiro o passo a passo</Link>
          <div className="w-full">
            <p className="text-sm text-neutral" aria-live="polite">Seu agente está {profile.progress}% pronto</p>
            <div role="progressbar" aria-label="Quanto da ficha está pronto" aria-valuenow={profile.progress} aria-valuemin={0} aria-valuemax={100} className="mt-1 h-2 overflow-hidden rounded-full bg-ink/10">
              <div className="h-full rounded-full bg-iris transition-all motion-reduce:transition-none" style={{ width: `${profile.progress}%` }} />
            </div>
          </div>
        </div>
      </header>

      <div className="flex border-b border-ink/10 bg-white lg:hidden">
        <button type="button" aria-pressed={tab === "chat"} onClick={() => setTab("chat")} className={tabClass(tab === "chat")}>Conversa</button>
        <button type="button" aria-pressed={tab === "sheet"} onClick={() => setTab("sheet")} className={tabClass(tab === "sheet")}>Ver meu agente</button>
      </div>

      <div className="mx-auto grid min-h-0 w-full max-w-6xl flex-1 lg:grid-cols-[3fr_2fr] lg:gap-6 lg:px-4">
        <section aria-label="Conversa" className={cn("min-h-0 flex-col", tab === "chat" ? "flex" : "hidden lg:flex")}>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4 lg:px-0" role="log">
            {messages.map((message) => (
              <p
                key={message.id}
                data-role={message.role}
                className={cn(
                  "max-w-[85%] whitespace-pre-wrap break-words rounded-xl px-4 py-3 text-base",
                  message.role === "user" ? "ml-auto bg-iris text-white" : "border border-ink/10 bg-white text-ink",
                )}
              >
                {message.content}
              </p>
            ))}
            {busy && <LoadingDots label="Pensando na resposta" />}
            {status === "coletando" && options?.connect === "clinicorp" && (
              <ClinicorpConnect
                onDone={(message, next) => { setMessages((current) => [...current, message]); setProfile(next); setConnected(true); }}
                onSkip={() => send(options.items[0]!)}
              />
            )}
            {asked && (
              <div className="rounded-xl border border-ink/10 bg-white p-4">
                <p className="mb-2 text-sm font-medium text-ink">Não entendi bem este campo. Preencha por aqui:</p>
                <FieldEditor
                  field={asked}
                  value={profile.values[asked.key]}
                  onSaved={(next) => { setProfile(next); setInChat(null); }}
                  onCancel={() => setInChat(null)}
                />
              </div>
            )}
            {status === "coletando" && <SourcesStage {...stage} />}
            {status === "coletando" && profile.progress === 100 && <ReviewStage {...stage} />}
            {status === "testando" && <TestStage {...stage} />}
            {(status === "conectando" || status === "conectado") && <WhatsappStage {...stage} />}
            <div ref={end} />
          </div>

          {status === "coletando" ? (
            <div className="space-y-3 border-t border-ink/10 bg-paper px-4 py-3 lg:px-0">
              {error && <p role="alert" className="text-sm text-danger">{error}</p>}
              {options && !options.connect && (
                <div role="group" aria-label="Opções de resposta" className="flex max-h-[24dvh] flex-wrap gap-2 overflow-y-auto">
                  {options.items.map((item) => {
                    const on = picked.includes(item);
                    return (
                      <Button
                        key={item}
                        type="button"
                        size="sm"
                        variant={on ? "soft" : "outline"}
                        aria-pressed={options.multiple ? on : undefined}
                        disabled={audioBusy}
                        onClick={() => (options.multiple ? setPicked(on ? picked.filter((p) => p !== item) : [...picked, item]) : send(item))}
                      >
                        {item}
                      </Button>
                    );
                  })}
                  <Button type="button" size="sm" variant="outline" onClick={() => input.current?.focus()}>Outro</Button>
                </div>
              )}
              <AudioInput disabled={busy || importing} reply={last?.role === "assistant" ? last.content : undefined}
                onBusy={setAudioBusy} onError={setError} onText={text => {
                setDraft(current => [current.trim(), text].filter(Boolean).join(" "));
                requestAnimationFrame(() => input.current?.focus());
              }} />
              <form onSubmit={(e) => { e.preventDefault(); void send(answer); }} className="flex gap-2">
                <Input ref={input} aria-label="Sua resposta" disabled={busy} placeholder={picked.length ? "Complemento opcional" : "Escreva sua resposta"} maxLength={2000} value={draft} onChange={(e) => setDraft(e.target.value)} />
                <Button type="submit" disabled={!answer || audioBusy || importing || busy} loading={busy} loadingLabel="Enviando">
                  <Send aria-hidden className="size-4" />
                  <span>Enviar</span>
                </Button>
              </form>
            </div>
          ) : (
            error && <p role="alert" className="px-4 py-3 text-sm text-danger lg:px-0">{error}</p>
          )}
        </section>

        <aside aria-label="Ficha do agente" className={cn("min-h-0 overflow-y-auto px-4 py-4 lg:px-0", tab === "sheet" ? "block" : "hidden lg:block")}>
          {connected && status === "coletando" && (
            <Button type="button" size="sm" variant="outline" className="mb-3" loading={importing} loadingLabel="Lendo o Clinicorp" disabled={busy || audioBusy} onClick={importAgain}>
              Puxar dados do Clinicorp de novo
            </Button>
          )}
          <AgentSheet
            profile={profile}
            agentLimit={initial.agentLimit}
            editing={editing}
            fresh={fresh}
            onEdit={(field) => { setEditing(field); setFresh(null); }}
            onSaved={(next) => { setProfile(next); setEditing(null); }}
            onConfirm={confirmField}
          />
        </aside>
      </div>
    </main>
  );
}
