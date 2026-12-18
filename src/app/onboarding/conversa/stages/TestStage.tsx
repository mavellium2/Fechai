"use client";

import { useEffect, useRef, useState } from "react";
import { RotateCcw, Send } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoadingDots } from "@/components/ui/loading-dots";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { TestMessage } from "@/modules/onboarding-chat/test-simulator";
import type { StageProps } from "./types";
import { AudioInput } from "../AudioInput";

const SUGGESTIONS = [
  "Quero marcar uma consulta",
  "Quanto custa a avaliação?",
  "Vocês atendem convênio?",
  "Estou com dor, conseguem me atender hoje?",
];

type Busy = "preparing" | "sending" | "correcting" | "restarting" | "conectando" | "coletando" | null;

/** Chama o servidor e devolve os dados ou a mensagem de erro, sem lançar. */
async function call<T>(url: string, method: string, body?: unknown): Promise<{ data: T; error?: never } | { data?: never; error: string }> {
  try {
    const res = await fetch(url, {
      method,
      ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
    const data = await res.json().catch(() => ({}));
    return res.ok ? { data: data as T } : { error: data.error ?? "Não foi possível concluir. Tente de novo." };
  } catch {
    return { error: "Sem conexão. Tente de novo." };
  }
}

export function TestStage({ profile, onStatus }: StageProps) {
  const [messages, setMessages] = useState<TestMessage[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState<Busy>("preparing");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState("");
  const [audioBusy, setAudioBusy] = useState(false);
  const [sending, setSending] = useState("");
  const [handedOff, setHandedOff] = useState(false);
  const [correcting, setCorrecting] = useState<string | null>(null);
  const [correction, setCorrection] = useState("");
  /** Pergunta da última correção, para conferir a resposta nova com um clique. */
  const [retry, setRetry] = useState("");
  const [attempt, setAttempt] = useState(0);
  const end = useRef<HTMLDivElement>(null);

  const agentName = String(profile.values.agentName ?? "seu agente");
  const person = profile.niche === "odontologia" ? "paciente" : "cliente";
  // Mudou a ficha ao lado durante o teste: o agente precisa receber de novo.
  const sheet = JSON.stringify(profile.values);

  useEffect(() => {
    let stale = false;
    // A espera junta edições seguidas e evita aplicar duas vezes na montagem.
    const timer = setTimeout(async () => {
      setBusy("preparing");
      setError("");
      const result = await call<{ messages: TestMessage[] }>("/api/onboarding/test", "POST");
      if (stale) return;
      setReady(!result.error);
      if (result.error !== undefined) setError(result.error);
      else setMessages(result.data.messages);
      setBusy(null);
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [sheet, attempt]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [messages, sending, correcting, notice]);

  async function send(text: string) {
    const content = text.trim();
    if (!content || busy || audioBusy) return;
    if (content.length > 2000) return setError("A mensagem pode ter até 2.000 caracteres.");
    setBusy("sending");
    setSending(content);
    setDraft("");
    setError("");
    setNotice("");
    setRetry("");
    const result = await call<{ messages: TestMessage[]; handedOff: boolean }>("/api/onboarding/test/messages", "POST", { text: content });
    if (result.error !== undefined) {
      setDraft(content);
      setError(result.error);
    } else {
      setMessages(result.data.messages);
      setHandedOff(result.data.handedOff);
    }
    setSending("");
    setBusy(null);
  }

  async function saveCorrection(messageId: string) {
    if (!correction.trim() || busy) return;
    setBusy("correcting");
    setError("");
    const text = correction.trim();
    const result = await call<{ question: string; applied: boolean; warning?: string }>("/api/onboarding/test/corrections", "POST", {
      messageId,
      correction: text,
    });
    setBusy(null);
    if (result.error !== undefined) return setError(result.error);
    setMessages((current) => current.map((m) => (m.id === messageId ? { ...m, correction: text } : m)));
    setCorrecting(null);
    setCorrection("");
    if (result.data.applied) {
      setNotice("Correção guardada. Pergunte de novo para conferir.");
      setRetry(result.data.question);
    } else setError(result.data.warning ?? "A correção foi guardada, mas ainda não chegou ao agente.");
  }

  async function restart() {
    if (busy) return;
    setBusy("restarting");
    setError("");
    const result = await call("/api/onboarding/test", "DELETE");
    if (result.error !== undefined) setError(result.error);
    else {
      setMessages([]);
      setHandedOff(false);
      setNotice("");
      setRetry("");
      setCorrecting(null);
    }
    setBusy(null);
  }

  async function leave(status: "conectando" | "coletando") {
    if (busy) return;
    setBusy(status);
    setError("");
    const result = await call("/api/onboarding/test", "PATCH", { status });
    setBusy(null);
    if (result.error !== undefined) return setError(result.error);
    onStatus(status);
  }

  return (
    <section aria-labelledby="teste-titulo" className="space-y-4 rounded-xl border border-iris/30 bg-white p-4 sm:p-6">
      <div>
        <h2 id="teste-titulo" className="font-display text-xl font-semibold text-ink">Fale com {agentName} como se fosse um {person}</h2>
        <p className="mt-1 text-sm text-neutral">
          É só um teste: nada vai para o WhatsApp e nenhum horário é marcado de verdade. Se uma resposta sair errada, toque em “Corrigir”.
        </p>
      </div>

      <div className="space-y-3 rounded-xl bg-paper p-3" role="log" aria-label="Conversa de teste">
        {messages.length === 0 && !sending && busy !== "preparing" && ready && (
          <p className="text-sm text-neutral">Mande a primeira mensagem ou escolha uma das sugestões abaixo.</p>
        )}
        {messages.map((message) => (
          <div key={message.id} className={cn("max-w-[85%]", message.role === "user" && "ml-auto")}>
            <p className="sr-only">{message.role === "user" ? `Você, como ${person}:` : `${agentName}:`}</p>
            <p
              className={cn(
                "whitespace-pre-wrap break-words rounded-xl px-4 py-3 text-base",
                message.role === "user" ? "bg-iris text-white" : "border border-ink/10 bg-white text-ink",
              )}
            >
              {message.content}
            </p>
            {message.role === "assistant" && correcting !== message.id && (
              <div className="mt-1 space-y-1">
                {message.correction && (
                  <p className="whitespace-pre-wrap break-words text-sm text-neutral">
                    <span className="font-medium text-ink">O certo seria:</span> {message.correction}
                  </p>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy !== null}
                  onClick={() => { setCorrecting(message.id); setCorrection(message.correction ?? ""); }}
                >
                  {message.correction ? "Mudar a correção" : "Corrigir"}
                </Button>
              </div>
            )}
            {correcting === message.id && (
              <form onSubmit={(e) => { e.preventDefault(); void saveCorrection(message.id); }} className="mt-2 space-y-2">
                <label htmlFor="teste-correcao" className="block text-sm font-medium text-ink">O certo seria…</label>
                <Textarea id="teste-correcao" autoFocus maxLength={1000} value={correction} onChange={(e) => setCorrection(e.target.value)} />
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" size="sm" disabled={correction.trim().length < 2} loading={busy === "correcting"} loadingLabel="Guardando">
                    Guardar correção
                  </Button>
                  <Button type="button" size="sm" variant="outline" disabled={busy === "correcting"} onClick={() => setCorrecting(null)}>
                    Cancelar
                  </Button>
                </div>
              </form>
            )}
          </div>
        ))}
        {sending && <p className="ml-auto max-w-[85%] whitespace-pre-wrap break-words rounded-xl bg-iris px-4 py-3 text-base text-white">{sending}</p>}
        {busy === "sending" && <LoadingDots label="O agente está respondendo" />}
        {busy === "preparing" && (
          <p className="flex items-center gap-2 text-sm text-neutral">
            <LoadingDots label={null} /> Preparando seu agente com a ficha
          </p>
        )}
        <div ref={end} />
      </div>

      {handedOff && <Alert>Neste ponto o agente chamaria alguém da sua equipe.</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      {!ready && busy !== "preparing" && (
        <Button type="button" size="sm" variant="outline" onClick={() => setAttempt((n) => n + 1)}>Tentar de novo</Button>
      )}

      {ready && (
        <div className="space-y-3">
          <div role="group" aria-label="Sugestões de pergunta" className="flex flex-wrap gap-2">
            {retry && (
              <Button type="button" size="sm" variant="soft" disabled={busy !== null || audioBusy} onClick={() => send(retry)}>Perguntar de novo</Button>
            )}
            {messages.length === 0 &&
              SUGGESTIONS.map((suggestion) => (
                <Button key={suggestion} type="button" size="sm" variant="outline" disabled={busy !== null || audioBusy} onClick={() => send(suggestion)}>
                  {suggestion}
                </Button>
              ))}
            {messages.length > 0 && (
              <Button type="button" size="sm" variant="ghost" disabled={busy !== null || audioBusy} onClick={restart}>
                <RotateCcw aria-hidden className="size-4" /> Recomeçar o teste
              </Button>
            )}
          </div>
          <AudioInput disabled={busy !== null} reply={messages.findLast(message => message.role === "assistant")?.content}
            onBusy={setAudioBusy} onError={setError}
            onText={text => setDraft(current => [current.trim(), text].filter(Boolean).join(" "))} />
          <form onSubmit={(e) => { e.preventDefault(); void send(draft); }} className="space-y-1">
            <label htmlFor="teste-mensagem" className="block text-sm font-medium text-ink">Mensagem do {person}</label>
            <div className="flex gap-2">
              <Input id="teste-mensagem" maxLength={2000} autoComplete="off" value={draft} onChange={(e) => setDraft(e.target.value)} />
              <Button type="submit" disabled={!draft.trim() || busy !== null || audioBusy} aria-label={`Enviar como ${person}`}>
                <Send aria-hidden className="size-4" />
              </Button>
            </div>
          </form>
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-t border-ink/10 pt-4">
        <Button type="button" variant="cta" disabled={!ready || busy !== null || audioBusy} loading={busy === "conectando"} loadingLabel="Salvando" onClick={() => leave("conectando")}>
          Está bom, conectar o WhatsApp
        </Button>
        <Button type="button" variant="outline" disabled={busy !== null || audioBusy} loading={busy === "coletando"} loadingLabel="Voltando" onClick={() => leave("coletando")}>
          Voltar para ajustar a ficha
        </Button>
      </div>
    </section>
  );
}
