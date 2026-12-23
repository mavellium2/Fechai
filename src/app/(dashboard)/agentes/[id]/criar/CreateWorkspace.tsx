"use client";

import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import type { Closing, FlowInput, QuestionCode } from "@/modules/agent-brief/types";
import { answerRequest, progressOf, type PanelItem } from "@/modules/first-agent/brief-panel";
import { AssistantPanel } from "../../AssistantPanel";
import { ActivationPanel } from "./ActivationPanel";
import { BriefPanel } from "./BriefPanel";
import "./criar.css";

type Props = {
  agent: { id: string; name: string };
  flow: FlowInput;
  items: PanelItem[];
  closing: Closing;
  blockers: string[];
  numbers: string[];
  hasActivated: boolean;
  otherAgents: string[];
};

const noop = () => {};

/** Duas colunas: o chat com o assistente e a ficha "Seu agente", com o fechamento embaixo. */
export function CreateWorkspace({ agent, flow, items, closing, blockers, numbers, hasActivated, otherAgents }: Props) {
  const router = useRouter();
  const [request, setRequest] = useState<{ id: number; text: string } | null>(null);
  const serial = useRef(0);
  const progress = progressOf(items);

  const ask = useCallback((text: string) => {
    serial.current += 1;
    setRequest({ id: serial.current, text });
    document.getElementById("criar-chat")?.scrollIntoView({ block: "nearest" });
  }, []);
  // A ficha mora no servidor: depois de cada resposta ou decisão, a página relê.
  const refresh = useCallback(() => router.refresh(), [router]);
  const askAbout = useCallback((code: QuestionCode) => ask(answerRequest(code)), [ask]);
  const openTest = useCallback(() => document.getElementById("criar-fechamento")?.scrollIntoView({ behavior: "smooth", block: "start" }), []);

  return (
    <div className="criar-agente">
      <header className="criar-agente-header">
        <Link href="/agentes" className="tenant-icon-button" aria-label="Voltar para os agentes"><ChevronLeft size={20} aria-hidden /></Link>
        <div>
          <h1>Criar agente</h1>
          <p>Eu pergunto, você responde do seu jeito. Nada vai ao ar sem o seu toque em Ativar.</p>
        </div>
      </header>
      <div className="criar-agente-body">
        <div id="criar-chat" className="criar-agente-chat">
          <AssistantPanel agentId={agent.id} open inline isNew flow={flow} request={request} onTurn={refresh} onClose={noop} onTest={openTest} />
        </div>
        <div className="criar-agente-side">
          <BriefPanel items={items} progress={progress} otherAgents={otherAgents} onAsk={ask} />
          <div id="criar-fechamento">
            <ActivationPanel agent={agent} closing={closing} blockers={blockers} numbers={numbers} hasActivated={hasActivated} onAsk={askAbout} />
          </div>
        </div>
      </div>
    </div>
  );
}
