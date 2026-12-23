"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleCheck, CircleSlash, ListTodo } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSaveFeedback } from "@/components/ui/toast";
import type { Closing, QuestionCode } from "@/modules/agent-brief/types";
import { activationGate } from "@/modules/first-agent/gate";
import { Sandbox } from "@/app/(dashboard)/conversas/Sandbox";
import { activateAgentAction, saveDraftAction } from "../../criar-actions";

const FINAL_TESTS = [
  "A função principal: faça a pergunta mais comum do seu negócio.",
  "Peça para falar com uma pessoa.",
  "Faça uma pergunta que ele não deve saber.",
];

type Props = {
  agent: { id: string; name: string };
  closing: Closing;
  blockers: string[];
  numbers: string[];
  hasActivated: boolean;
  /** Item pulado: leva o dono de volta à pergunta, no chat. */
  onAsk: (code: QuestionCode) => void;
};

/** Fechamento: o que o agente faz e não faz, o que falta, o teste final e o botão Ativar. */
export function ActivationPanel({ agent, closing, blockers, numbers, hasActivated, onAsk }: Props) {
  const router = useRouter();
  const feedback = useSaveFeedback({ entity: "agente" });
  const [reuse, setReuse] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const reasonId = useId();
  const gate = activationGate({ blockers, connected: numbers.length > 0, hasActivated, reuse });

  async function activate() {
    const result = await feedback.run(() => activateAgentAction(agent.id));
    if (result.ok) router.push(`/agentes/${agent.id}`);
  }
  async function later() {
    const result = await feedback.run(() => saveDraftAction(agent.id));
    if (result.ok) router.push("/agentes");
  }

  return (
    <section className="criar-fechamento" aria-labelledby="criar-fechamento-titulo">
      <h2 id="criar-fechamento-titulo">Antes de ativar</h2>
      <div className="criar-listas">
        <ClosingList title="Ele já faz" icon={<CircleCheck size={16} aria-hidden />} items={closing.does} empty="Ainda não há nada configurado." />
        <ClosingList title="Ele não faz" icon={<CircleSlash size={16} aria-hidden />} items={closing.doesNot} empty="Nenhum limite definido ainda." />
        <div>
          <h3><ListTodo size={16} aria-hidden /> Falta configurar</h3>
          {closing.missing.length ? (
            <ul>
              {closing.missing.map((item) => (
                <li key={`${item.code}-${item.label}`}>
                  <span>{item.label}</span>
                  {item.code === "ativacao"
                    ? <Link href="/integracoes">Conectar</Link>
                    : <button type="button" className="criar-link" onClick={() => onAsk(item.code as QuestionCode)}>Responder agora</button>}
                </li>
              ))}
            </ul>
          ) : <p>Nada pendente.</p>}
        </div>
      </div>

      <div className="criar-teste">
        <h3>Teste final</h3>
        <p>Converse com o agente como se fosse um contato. Nada chega a pessoas de verdade.</p>
        <ol>{FINAL_TESTS.map((test) => <li key={test}>{test}</li>)}</ol>
        <Button type="button" variant="outline" size="sm" aria-expanded={testOpen} onClick={() => setTestOpen(!testOpen)}>
          {testOpen ? "Fechar a conversa de teste" : "Abrir a conversa de teste"}
        </Button>
        {testOpen && <div className="criar-sandbox"><Sandbox agentId={agent.id} agentName={agent.name} /></div>}
      </div>

      <div className="criar-numero">
        <h3>WhatsApp</h3>
        {numbers.length === 0 ? (
          <p>Nenhum número conectado. <Link href="/integracoes">Conectar o WhatsApp</Link>, ou salve como rascunho e conecte depois.</p>
        ) : hasActivated ? (
          <div>
            <p>Número já conectado: {numbers.join(", ")}.</p>
            <Button type="button" variant={reuse ? "default" : "outline"} size="sm" aria-pressed={reuse} onClick={() => setReuse(!reuse)}>
              {reuse ? "Vou usar o número já conectado" : "Usar o número já conectado"}
            </Button>
          </div>
        ) : <p>Número conectado: {numbers.join(", ")}.</p>}
        <Button type="button" variant="ghost" size="sm" onClick={() => router.refresh()}>Conferir de novo</Button>
      </div>

      <div className="criar-ativar">
        {gate.reason && <p id={reasonId} role="status" className="criar-motivo">{gate.reason}</p>}
        <div className="criar-ativar-botoes">
          <Button type="button" variant="cta" disabled={!gate.canActivate || feedback.saving} loading={feedback.saving} loadingLabel="Ativando"
            aria-describedby={gate.reason ? reasonId : undefined} onClick={() => void activate()}>
            Ativar
          </Button>
          <Button type="button" variant="ghost" disabled={feedback.saving} onClick={() => void later()}>Conectar depois</Button>
        </div>
        <p className="criar-aviso">Ao ativar, o agente passa a responder contatos reais que escreverem no número conectado. Você pode desligá-lo depois em Agentes.</p>
      </div>
    </section>
  );
}

function ClosingList({ title, icon, items, empty }: { title: string; icon: React.ReactNode; items: string[]; empty: string }) {
  return (
    <div>
      <h3>{icon} {title}</h3>
      {items.length ? <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul> : <p>{empty}</p>}
    </div>
  );
}
