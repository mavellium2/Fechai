"use client";

import { useState } from "react";
import { History, Plus, Trash2 } from "lucide-react";
import type { ConversationSummary } from "@/modules/agent-assistant/chat/conversations";
import { newAssistantConversation, type AssistantResult } from "./assistant-actions";

type Ok = Extract<AssistantResult, { ok: true }>;

/** Conversas do agente e a que está aberta; `open` troca o conteúdo do chat. */
export function useAssistantConversations(busy: { isBusy: () => boolean; setBusy: (busy: boolean) => void }, apply: (result: Ok) => void, fail: (message: string) => void) {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);

  function show(result: Ok) {
    if (result.conversations) setConversations(result.conversations);
    if (result.conversationId !== undefined) setConversationId(result.conversationId);
  }

  async function open(run: () => Promise<AssistantResult>) {
    if (busy.isBusy()) return;
    busy.setBusy(true); setListOpen(false);
    try {
      const result = await run();
      if (!result.ok) return fail(result.error);
      show(result);
      apply(result);
    } catch {
      fail("Não consegui abrir a conversa. Tente de novo.");
    } finally {
      busy.setBusy(false);
    }
  }

  return { conversations, conversationId, listOpen, setListOpen, show, open };
}

type State = ReturnType<typeof useAssistantConversations>;

export function ConversationTools({ agentId, state, disabled }: { agentId: string; state: State; disabled: boolean }) {
  return (
    <div className="assistant-conversation-tools">
      <button type="button" className="tenant-icon-button" aria-label="Nova conversa" title="Nova conversa" disabled={disabled} onClick={() => void state.open(() => newAssistantConversation(agentId))}><Plus size={18} /></button>
      <button type="button" className="tenant-icon-button" aria-label="Conversas anteriores" title="Conversas anteriores" aria-expanded={state.listOpen} onClick={() => state.setListOpen((current) => !current)}><History size={18} /></button>
    </div>
  );
}

export function ConversationList({ state, disabled, onPick, onRemove }: { state: State; disabled: boolean; onPick: (id: string) => Promise<AssistantResult>; onRemove: (id: string) => Promise<AssistantResult> }) {
  return (
    <nav className="assistant-conversations" aria-label="Conversas deste agente">
      {state.conversations.length === 0 && <p>Nenhuma conversa ainda.</p>}
      <ul>
        {state.conversations.map((conversation) => (
          <li key={conversation.id} className={conversation.id === state.conversationId ? "assistant-conversation-current" : undefined}>
            <button type="button" className="assistant-conversation-open" disabled={disabled} onClick={() => void state.open(() => onPick(conversation.id))}>{conversation.title || "Nova conversa"}</button>
            <button type="button" className="assistant-conversation-delete" aria-label={`Apagar a conversa ${conversation.title || "em branco"}`} title="Apagar" disabled={disabled}
              onClick={() => { if (window.confirm("Apagar esta conversa? As mudanças já aplicadas no agente continuam.")) void state.open(() => onRemove(conversation.id)); }}><Trash2 size={14} /></button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
