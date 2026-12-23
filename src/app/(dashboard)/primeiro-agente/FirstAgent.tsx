"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import type { OnboardingStatus } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { flowFor } from "@/modules/first-agent/entry";
import { AssistantPanel } from "../agentes/AssistantPanel";
import { ActivateStep } from "./ActivateStep";
import { TestStep } from "./TestStep";
import { callWhatsapp, WhatsappStep } from "./WhatsappStep";
import "./primeiro-agente.css";

type Props = {
  agentId: string;
  agentName: string;
  initialStatus: OnboardingStatus;
  /** "paciente" ou "cliente". */
  person: string;
  audience: string;
};

const noop = () => {};
/** O fluxo geral de criar agente, aberto pela entrada "primeiro". Constante: o painel só lê o histórico uma vez. */
const FIRST_FLOW = flowFor("primeiro");

/** Chat do assistente ao lado dos três passos: Testar, Conectar o WhatsApp e Ativar. */
export function FirstAgent({ agentId, agentName, initialStatus, person, audience }: Props) {
  const router = useRouter();
  const [status, setStatus] = useState(initialStatus);
  const [connected, setConnected] = useState(false);
  const [later, setLater] = useState<"idle" | "busy">("idle");
  const [error, setError] = useState("");

  const onState = useCallback((state: { status: OnboardingStatus; connected: boolean }) => {
    setStatus(state.status);
    setConnected(state.connected);
  }, []);

  // Só o chat até a pessoa pedir o teste (ou já ter passado dele): os passos aparecem então ao lado.
  const [askedTest, setAskedTest] = useState(false);
  const goToTest = useCallback(() => {
    setAskedTest(true);
    setTimeout(() => document.getElementById("passo-testar")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }, []);
  const showSteps = askedTest || status === "conectando" || status === "conectado";
  const connecting = status === "conectando" || status === "conectado";

  async function connectLater() {
    setLater("busy");
    setError("");
    const res = await callWhatsapp("later");
    if (res.ok) return router.push("/inicio");
    setError(res.error);
    setLater("idle");
  }

  return (
    <div className={showSteps ? "primeiro-agente" : "primeiro-agente primeiro-agente-solo"}>
      <div className="primeiro-agente-chat">
        <AssistantPanel agentId={agentId} open inline flow={FIRST_FLOW} onClose={noop} onTest={goToTest} />
      </div>
      {showSteps && <div className="primeiro-agente-steps">
        <ol className="primeiro-agente-list">
          <li id="passo-testar">
            <span className="primeiro-agente-step-label">Passo 1 · Testar</span>
            <TestStep agentName={agentName} person={person} status={status} onStatus={setStatus} />
          </li>
          <li>
            <span className="primeiro-agente-step-label">Passo 2 · Conectar o WhatsApp</span>
            {connecting ? (
              <WhatsappStep onState={onState} />
            ) : (
              <p className="primeiro-agente-locked">Disponível depois que você aprovar o teste.</p>
            )}
          </li>
          <li>
            <span className="primeiro-agente-step-label">Passo 3 · Ativar</span>
            <ActivateStep audience={audience} ready={connected && status === "conectado"} />
          </li>
        </ol>
        <div className="primeiro-agente-later">
          {error && <p role="alert">{error}</p>}
          <Button type="button" variant="ghost" size="sm" loading={later === "busy"} loadingLabel="Abrindo o painel" disabled={later === "busy"} onClick={connectLater}>
            Conectar depois
          </Button>
          <p>Se deixar para depois, o painel abre com o agente desligado. Você volta aqui quando quiser, em /primeiro-agente.</p>
        </div>
      </div>}
    </div>
  );
}
