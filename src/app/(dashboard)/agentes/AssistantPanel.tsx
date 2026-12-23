"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { AssistantText } from "./AssistantText";
import { ArrowUp, MessageCircle, Paperclip, Sparkles, X } from "lucide-react";
import { useSaveFeedback } from "@/components/ui/toast";
import type { FlowInput } from "@/modules/agent-brief/types";
import type { ChatEntry } from "@/modules/agent-assistant/chat/history";
import type { ChangeView } from "@/modules/agent-assistant/types";
import { applyAssistantChange, loadAssistantHistory, rejectAssistantChange, removeAssistantConversation, sendAssistantMessage, undoAssistantChange } from "./assistant-actions";
import { useComposerExtras } from "./AssistantComposer";
import { ConversationList, ConversationTools, useAssistantConversations } from "./AssistantConversations";
import { AudioInput } from "@/app/onboarding/conversa/AudioInput";
import { splitAttachment } from "@/modules/agent-assistant/chat/attachment";
import { CLOSED_LABEL, cardMode, describeState, splitOptions } from "./assistant-view";
import "./assistant.css";

const MAX_TEXT = 1500;
const EXAMPLES = ["Fala mais informal", "Só cobra em horário comercial", "Quando pedirem preço, passa pra mim"];

type Props = {
  agentId: string; isNew?: boolean; open: boolean; onClose: () => void; onTest: () => void;
  /** Fluxo de criar agente: o assistente conduz as perguntas (primeiro agente, novo ou cópia). */
  flow?: FlowInput;
  /** Pedido vindo de fora do chat (clicar num item da ficha): cada `id` novo vira uma mensagem do dono. */
  request?: { id: number; text: string } | null;
  /** Depois de cada resposta do assistente ou decisão sobre um cartão: a tela reconfere a ficha. */
  onTurn?: () => void;
  /** Ocupa o espaço da coluna em vez de abrir como painel lateral; sem botão de fechar. */
  inline?: boolean;
};

/** Chat "Ajustar conversando": o assistente propõe, o cliente decide no cartão. */
export function AssistantPanel({ agentId, isNew = false, open, onClose, onTest, flow, request = null, onTurn, inline = false }: Props) {
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [changes, setChanges] = useState<Record<string, ChangeView>>({});
  const [loaded, setLoaded] = useState(false);
  const [sending, setSending] = useState(false);
  /** O que o dono acabou de enviar: aparece na hora, antes de o servidor responder. */
  const [pending, setPending] = useState<{ text: string; file: string | null } | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const { attachment, setAttachment, reading, voiceBusy, setVoiceBusy, picker, attach } = useComposerExtras(input, setError);
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const feedback = useSaveFeedback({ entity: "mudança", gender: "f" });
  const log = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const started = useRef(false);
  const conversationState = useAssistantConversations({ isBusy: () => busy.current, setBusy: (value) => { busy.current = value; } }, (result) => {
    setMessages(result.messages ?? []);
    remember(result.changes ?? []);
    input.current?.focus();
  }, setError);
  const { conversationId } = conversationState;
  const titleId = useId();

  const remember = useCallback((list: ChangeView[]) => setChanges((current) => ({ ...current, ...Object.fromEntries(list.map((c) => [c.id, c])) })), []);

  // O histórico só é lido na primeira abertura.
  useEffect(() => {
    if (!open || started.current) return;
    started.current = true;
    void loadAssistantHistory(agentId, flow).then((result) => {
      setLoaded(true);
      if (!result.ok) return setError(result.error);
      setMessages(result.messages ?? []);
      remember(result.changes ?? []);
      conversationState.show(result);
    });
    // `conversationState.show` só grava estado; a leitura acontece uma vez, na primeira abertura.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, agentId, flow, remember]);

  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  // Pedido da ficha: espera o histórico carregar e manda uma vez por `id`.
  const handled = useRef<number | null>(null);
  useEffect(() => {
    if (!request || !loaded || handled.current === request.id) return;
    handled.current = request.id;
    void send(request.text);
    // `send` lê só refs e estado já estável; o pedido é o único gatilho.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request, loaded]);
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [messages, changes, sending, pending]);

  async function send(text: string) {
    const content = text.trim();
    if ((!content && !attachment) || busy.current) return;
    busy.current = true; setSending(true); setError("");
    const sentAttachment = attachment;
    setPending({ text: content, file: sentAttachment?.name ?? null });
    if (input.current) { input.current.value = ""; input.current.style.height = "auto"; }
    setAttachment(null);
    try {
      const result = await sendAssistantMessage(agentId, content, flow, sentAttachment, conversationId);
      if (!result.ok) {
        // Falhou: o texto volta para o campo, para a pessoa não perder o que escreveu.
        if (input.current) input.current.value = content;
        setAttachment(sentAttachment);
        return setError(result.error);
      }
      setMessages((current) => [...current, ...(result.messages ?? [])]);
      conversationState.show(result);
      if (result.change) remember([result.change]);
      onTurn?.();
    } catch {
      if (input.current) input.current.value = content;
      setAttachment(sentAttachment);
      setError("Não consegui enviar agora. Tente de novo.");
    } finally {
      setPending(null);
      busy.current = false; setSending(false); input.current?.focus();
    }
  }

  function addVoice(text: string) {
    if (!input.current) return;
    input.current.value = [input.current.value.trim(), text].filter(Boolean).join(" ").slice(0, MAX_TEXT);
    input.current.focus();
  }

  async function decide(run: () => ReturnType<typeof applyAssistantChange>) {
    const result = await feedback.run(run);
    if (result.ok && "change" in result) { remember([result.change as ChangeView]); onTurn?.(); }
    // Estado mudou por fora (ex.: mudança desatualizada): a lista do servidor é a verdade.
    else void loadAssistantHistory(agentId, flow, conversationId).then((fresh) => fresh.ok && remember(fresh.changes ?? []));
  }

  const lastBot = messages.findLast((m) => m.role === "assistant");

  return (
    <aside className={`agent-sandbox-panel agent-assistant-panel${inline ? " agent-assistant-inline" : ""}`} aria-labelledby={titleId} hidden={!open}>
      <header>
        <div><h2 id={titleId}>{flow ? "Criar seu agente" : "Ajustar conversando"}</h2></div>
        {!flow && <ConversationTools agentId={agentId} state={conversationState} disabled={sending} />}
        {!inline && <button className="tenant-icon-button" aria-label="Fechar o ajuste por conversa" onClick={onClose}><X size={18} /></button>}
      </header>
      {!flow && conversationState.listOpen && <ConversationList state={conversationState} disabled={sending} onPick={(id) => loadAssistantHistory(agentId, undefined, id)} onRemove={(id) => removeAssistantConversation(agentId, id)} />}
      <div className="assistant-log" ref={log} role="log" aria-live="polite" aria-busy={sending}>
        {loaded && !messages.length && (flow ? (
          <div className="assistant-empty">Estou preparando a primeira pergunta. Se demorar, escreva abaixo o que você quer que o agente faça.</div>
        ) : (
          <div className="assistant-empty">
            {isNew
              ? "Seu agente foi criado. Conte como é o seu negócio e como você quer que ele atenda, do seu jeito. Por exemplo:"
              : "Diga o que você quer mudar no agente, do seu jeito. Por exemplo:"}
            <ul>{EXAMPLES.map((example) => <li key={example}>{example}</li>)}</ul>
          </div>
        ))}
        {messages.map((message) => {
          const change = message.changeId ? changes[message.changeId] : undefined;
          const { text, options, multiple } = message.role === "assistant" ? splitOptions(message.content) : { text: message.content, options: [], multiple: false };
          return (
            <div key={message.id} style={{ display: "contents" }}>
              <div className={`assistant-msg ${message.role === "user" ? "assistant-msg-user" : "assistant-msg-bot"}`}>
                {message.role === "user" ? (() => { const parts = splitAttachment(text); return <>{parts.text}{parts.file && <span className="assistant-file"><Paperclip size={12} aria-hidden /> {parts.file}</span>}</>; })() : <AssistantText text={text} />}
              </div>
              {options.length > 0 && message === lastBot && !change && (
                <div className="assistant-options" role="group" aria-label={multiple ? "Marque quantas quiser" : "Opções de resposta"}>
                  {options.map((option) => {
                    const on = multiple && picked.includes(option);
                    return (
                      <button key={option} disabled={sending} aria-pressed={multiple ? on : undefined} className={on ? "assistant-option-on" : undefined}
                        onClick={() => (multiple ? setPicked(on ? picked.filter((p) => p !== option) : [...picked, option]) : void send(option))}>
                        {multiple && <span className="assistant-check" aria-hidden>{on ? "✓" : ""}</span>}{option}
                      </button>
                    );
                  })}
                  {multiple && (
                    <button className="assistant-primary assistant-options-send" disabled={sending || !picked.length}
                      onClick={() => { const chosen = options.filter((o) => picked.includes(o)).join(", "); setPicked([]); void send(chosen); }}>
                      {picked.length ? `Enviar (${picked.length})` : "Marque as opções"}
                    </button>
                  )}
                </div>
              )}
              {change && (
                <ChangeCard
                  change={change}
                  busy={feedback.saving}
                  confirmed={confirmed[change.id] ?? false}
                  onConfirm={(value) => setConfirmed((current) => ({ ...current, [change.id]: value }))}
                  onTest={onTest}
                  onApply={() => void decide(() => applyAssistantChange(agentId, change.id, confirmed[change.id] ?? false))}
                  onUndo={() => void decide(() => undoAssistantChange(agentId, change.id))}
                  onReject={() => void decide(() => rejectAssistantChange(agentId, change.id))}
                />
              )}
            </div>
          );
        })}
        {pending && (
          <div className="assistant-msg assistant-msg-user">
            {pending.text}{pending.file && <span className="assistant-file"><Paperclip size={12} aria-hidden /> {pending.file}</span>}
          </div>
        )}
        {sending && <div className="assistant-msg assistant-msg-bot assistant-typing" role="status" aria-label="Escrevendo"><span /><span /><span /></div>}
      </div>
      {error && <p className="assistant-error" role="alert">{error}</p>}
      {attachment && (
        <div className="assistant-attached">
          <Paperclip size={13} aria-hidden /> <span>{attachment.name}</span>
          <button type="button" aria-label="Tirar o arquivo" onClick={() => setAttachment(null)}><X size={13} aria-hidden /></button>
        </div>
      )}
      <form className="assistant-composer" onSubmit={(event) => { event.preventDefault(); void send(input.current?.value ?? ""); }}>
        <input ref={picker} type="file" hidden accept=".pdf,.txt,.md,.csv,application/pdf,text/plain" onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void attach(file);
        }} />
        <textarea ref={input} rows={1} maxLength={MAX_TEXT} aria-label={flow ? "Sua resposta" : "O que você quer ajustar"} placeholder={reading ? "Lendo o arquivo…" : flow ? "Escreva a sua resposta" : "Ex.: fala mais informal"}
          onInput={(event) => { const box = event.currentTarget; box.style.height = "auto"; box.style.height = `${Math.min(box.scrollHeight, 200)}px`; }}
          onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(event.currentTarget.value); } }} />
        <div className="assistant-tools">
          <button type="button" className="assistant-icon" aria-label="Enviar arquivo" title="Enviar arquivo (PDF ou texto)" disabled={sending || reading} onClick={() => picker.current?.click()}><Paperclip size={18} aria-hidden /></button>
          <span className="assistant-spacer" />
          <AudioInput compact endpoint="/api/assistente/audio" disabled={sending || reading} onBusy={setVoiceBusy} onError={setError} onText={addVoice} />
          <button type="submit" className="assistant-send" disabled={sending || voiceBusy} aria-label="Enviar"><ArrowUp size={18} aria-hidden /></button>
        </div>
      </form>
    </aside>
  );
}

function ChangeCard({ change, busy, confirmed, onConfirm, onTest, onApply, onUndo, onReject }: {
  change: ChangeView; busy: boolean; confirmed: boolean;
  onConfirm: (value: boolean) => void; onTest: () => void; onApply: () => void; onUndo: () => void; onReject: () => void;
}) {
  const mode = cardMode(change);
  const status = mode === "applied" ? "Aplicada" : mode === "outdated" ? "Desatualizada" : mode === "closed" ? CLOSED_LABEL[change.status] ?? "Encerrada" : "Aguardando você";
  return (
    <section className={`assistant-card assistant-card-${mode === "outdated" ? "warn" : mode}`} aria-label="Mudança proposta">
      <div><span className="assistant-card-status">{status}</span><h3>{change.summary}</h3></div>
      <dl className="assistant-diff">
        <div><dt>Antes</dt><dd>{describeState(change.before)}</dd></div>
        <div><dt>Depois</dt><dd>{describeState(change.after)}</dd></div>
      </dl>
      {change.scope === "account" && (change.affectedAgents?.length ?? 0) > 1 && (
        <p className="assistant-card-warn-text">Isso muda para todos os agentes da conta: {change.affectedAgents!.join(", ")}.</p>
      )}
      <Link href={change.screen} className="assistant-card-link">Ver na tela de configuração</Link>
      {mode === "outdated" && <p className="assistant-card-warn-text">O agente mudou depois desta proposta, ou ela venceu. Peça de novo e eu preparo outra.</p>}
      {mode === "pending" && change.needsConfirmation && (
        <label className="assistant-confirm">
          <input type="checkbox" checked={confirmed} onChange={(event) => onConfirm(event.target.checked)} />
          <span>{change.confirmationText ?? "Entendo que isto liga um envio automático de mensagens aos contatos."}</span>
        </label>
      )}
      {mode === "pending" && change.handEditedPrompt && (
        <details className="assistant-prompt-diff">
          <summary>Ver o prompt atual, que será refeito</summary>
          <pre>{change.handEditedPrompt}</pre>
        </details>
      )}
      {mode === "pending" && (
        <div className="assistant-actions">
          <button className="assistant-primary" disabled={busy || (change.needsConfirmation && !confirmed)} onClick={onApply}>Aplicar</button>
          <button disabled={busy} onClick={onTest}>Testar</button>
          <button disabled={busy} onClick={onReject}>Cancelar</button>
        </div>
      )}
      {mode === "applied" && (
        <div className="assistant-actions">
          <button disabled={busy} onClick={onUndo}>Desfazer</button>
          <button disabled={busy} onClick={onTest}>Testar</button>
        </div>
      )}
    </section>
  );
}

/** Classe da área de trabalho: o painel lateral abre para o teste ou para o assistente. */
export const workspaceClass = (testOpen: boolean, assistantOpen: boolean) => `agent-workspace agent-v7 ${testOpen || assistantOpen ? "agent-test-open" : ""}`;

/** Botões "Testar conversa" e "Ajustar conversando": abrir um fecha o outro. */
export function PanelToggles({ testOpen, assistantOpen, onTest, onAssistant }: { testOpen: boolean; assistantOpen: boolean; onTest: (open: boolean) => void; onAssistant: (open: boolean) => void }) {
  return <>
    <button className="agent-test-button" onClick={() => { onAssistant(false); onTest(!testOpen); }} aria-expanded={testOpen}><MessageCircle size={15} />Testar conversa</button>
    <button className="agent-test-button" onClick={() => { onTest(false); onAssistant(!assistantOpen); }} aria-expanded={assistantOpen} title="Peça mudanças em linguagem comum: tom, follow-up, chamar a equipe, áudio, ligar e desligar"><Sparkles size={15} />Ajustar conversando</button>
  </>;
}
