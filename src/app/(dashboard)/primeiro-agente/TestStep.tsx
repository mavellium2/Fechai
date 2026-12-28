"use client";

import { useEffect, useRef, useState } from "react";
import { RotateCcw, Send } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoadingDots } from "@/components/ui/loading-dots";
import { cn } from "@/lib/utils";
import type { TestMessage } from "@/modules/onboarding-chat/test-simulator";
import type { OnboardingStatus } from "@prisma/client";
import { AudioInput } from "@/app/onboarding/conversa/AudioInput";

const SUGGESTIONS = [
  "Quero marcar uma consulta",
  "Quanto custa a avaliação?",
  "Vocês atendem convênio?",
  "Estou com dor, conseguem me atender hoje?",
];

type Busy = "preparing" | "sending" | "restarting" | "conectando" | null;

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

type Props = {
  agentName: string;
  /** "paciente" ou "cliente": quem escreve nesta conversa de teste. */
  person: string;
  status: OnboardingStatus;
  onStatus: (status: OnboardingStatus) => void;
};

/** Passo "Testar": conversa simulada com o agente que o assistente está configurando. */
export function TestStep({ agentName, person, status, onStatus }: Props) {
  const [messages, setMessages] = useState<TestMessage[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState<Busy>("preparing");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState("");
  const [audioBusy, setAudioBusy] = useState(false);
  const [sending, setSending] = useState("");
  const [handedOff, setHandedOff] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const end = useRef<HTMLDivElement>(null);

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
  }, [attempt]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [messages, sending, notice]);

  async function send(text: string) {
    const content = text.trim();
    if (!content || busy || audioBusy) return;
    if (content.length > 2000) return setError("A mensagem pode ter até 2.000 caracteres.");
    setBusy("sending");
    setSending(content);
    setDraft("");
    setError("");
    setNotice("");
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
    }
    setBusy(null);
  }

  async function connect() {
    if (busy) return;
    setBusy("conectando");
    setError("");
    const result = await call("/api/onboarding/test", "PATCH", { status: "conectando" });
    setBusy(null);
    if (result.error !== undefined) return setError(result.error);
    onStatus("conectando");
  }

  return (
    <section aria-labelledby="teste-titulo" className="space-y-4 rounded-xl border border-iris/30 bg-surface p-4 sm:p-6">
      <div>
        <h2 id="teste-titulo" className="font-display text-xl font-semibold text-fg">Fale com {agentName} como se fosse um {person}</h2>
        <p className="mt-1 text-sm text-muted">
          É só um teste: nada vai para o WhatsApp e nenhum horário é marcado de verdade. Se uma resposta sair errada, conte ao assistente ao lado o que era para dizer: ele propõe o ajuste e você aplica.
        </p>
      </div>

      <div className="space-y-3 rounded-xl bg-soft p-3" role="log" aria-label="Conversa de teste">
        {messages.length === 0 && !sending && busy !== "preparing" && ready && (
          <p className="text-sm text-muted">Mande a primeira mensagem ou escolha uma das sugestões abaixo.</p>
        )}
        {messages.map((message) => (
          <div key={message.id} className={cn("max-w-[85%]", message.role === "user" && "ml-auto")}>
            <p className="sr-only">{message.role === "user" ? `Você, como ${person}:` : `${agentName}:`}</p>
            <p
              className={cn(
                "whitespace-pre-wrap break-words rounded-xl px-4 py-3 text-base",
                message.role === "user" ? "bg-iris-solid text-white" : "border border-line bg-surface text-fg",
              )}
            >
              {message.content}
            </p>
          </div>
        ))}
        {sending && <p className="ml-auto max-w-[85%] whitespace-pre-wrap break-words rounded-xl bg-iris-solid px-4 py-3 text-base text-white">{sending}</p>}
        {busy === "sending" && <LoadingDots label="O agente está respondendo" />}
        {busy === "preparing" && (
          <p className="flex items-center gap-2 text-sm text-muted">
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
            <label htmlFor="teste-mensagem" className="block text-sm font-medium text-fg">Mensagem do {person}</label>
            <div className="flex gap-2">
              <Input id="teste-mensagem" maxLength={2000} autoComplete="off" value={draft} onChange={(e) => setDraft(e.target.value)} />
              <Button type="submit" disabled={!draft.trim() || busy !== null || audioBusy} aria-label={`Enviar como ${person}`}>
                <Send aria-hidden className="size-4" />
              </Button>
            </div>
          </form>
        </div>
      )}

      {status === "testando" && (
        <div className="flex flex-wrap gap-2 border-t border-line pt-4">
          <Button type="button" variant="cta" disabled={!ready || busy !== null || audioBusy} loading={busy === "conectando"} loadingLabel="Salvando" onClick={connect}>
            Está bom, conectar o WhatsApp
          </Button>
        </div>
      )}
    </section>
  );
}
