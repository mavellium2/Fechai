"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Pause, Play, RefreshCw, SlidersHorizontal, Unplug } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { StatusDot } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-dialog";
import { phoneLabel } from "@/lib/format";
import { NUMBER_ROW_GRID } from "./number-row-grid";
import { OPEN_NUMBER_RULES } from "./whatsapp-rules-event";
import { disconnectWhatsapp, setWhatsappAgentReplies } from "./whatsapp-control-actions";

/**
 * Linha de um número conectado na tabela de números por QR code: telefone,
 * desde quando, estado e as ações (verificar, pausar o agente, regras, desconectar).
 */
export function WhatsappNumberRow({
  phone,
  heading,
  connectedSince,
  agentReplies,
  unitId,
  slot,
  verifying,
  onVerify,
  error: outerError,
}: {
  phone?: string | null;
  heading?: ReactNode;
  connectedSince?: string;
  agentReplies: boolean;
  unitId?: string;
  slot: number;
  verifying: boolean;
  onVerify: () => void;
  error: string | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [agentOn, setAgentOn] = useState(agentReplies);
  const [ownError, setOwnError] = useState<string | null>(null);
  const error = ownError ?? outerError;
  const busy = pending || verifying;

  return (
    <div className={`${NUMBER_ROW_GRID} items-center gap-x-4 gap-y-1`}>
      <div className="relative flex min-w-0 flex-wrap items-center justify-center gap-x-2">
        <p className="text-sm font-semibold text-white">{phone ? phoneLabel(phone) : "Seu número"}</p>
        {/* Ao lado do telefone sem empurrá-lo: o telefone fica no centro da coluna. */}
        <span className="md:absolute md:left-full md:top-1/2 md:ml-1 md:-translate-y-1/2">{heading}</span>
      </div>
      <p className="text-center text-sm text-white/70">
        <span className="md:hidden">Conectado em </span>
        {connectedSince ?? "—"}
      </p>
      <div className="flex justify-center">
        {agentOn ? <StatusDot tone="success">Conectado</StatusDot> : <StatusDot tone="warn">Agente pausado</StatusDot>}
      </div>
      <div className="flex items-center justify-center gap-1">
        <Button
          size="icon"
          variant="ghost"
          title="Verificar conexão"
          aria-label="Verificar conexão"
          onClick={onVerify}
          loading={pending}
          loadingLabel="Verificando"
        >
          <RefreshCw size={16} aria-hidden />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          title={agentOn ? "Pausar o agente neste número" : "Retomar o agente neste número"}
          aria-label={agentOn ? "Pausar o agente neste número" : "Retomar o agente neste número"}
          aria-pressed={!agentOn}
          disabled={busy}
          onClick={() =>
            start(async () => {
              const res = await setWhatsappAgentReplies("evolution", !agentOn, unitId, slot);
              if (!res.ok) {
                setOwnError(res.error ?? "Não foi possível alterar.");
                return;
              }
              setOwnError(null);
              setAgentOn(!agentOn);
              router.refresh();
            })
          }
        >
          {agentOn ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />}
        </Button>
        <Button
          size="icon"
          variant="ghost"
          title="Regras deste número"
          aria-label="Regras deste número"
          onClick={() => window.dispatchEvent(new CustomEvent(OPEN_NUMBER_RULES, { detail: slot }))}
        >
          <SlidersHorizontal size={16} aria-hidden />
        </Button>
        <ConfirmButton
          size="icon"
          variant="ghost"
          title="Desconectar"
          aria-label="Desconectar"
          disabled={busy}
          confirm={{
            title: "Desconectar o número?",
            description:
              "O WhatsApp sai do ar e para de receber mensagens. O agente volta a atender quando você conectar o número de novo.",
            confirmLabel: "Desconectar",
            tone: "danger",
          }}
          onConfirm={async () => {
            const res = await disconnectWhatsapp("evolution", unitId, slot);
            if (!res.ok) setOwnError(res.error ?? "Não foi possível desconectar.");
            router.refresh();
          }}
        >
          <Unplug size={16} aria-hidden />
        </ConfirmButton>
      </div>
      <div aria-live="polite" className="col-span-full">{error && <Alert tone="danger">{error}</Alert>}</div>
    </div>
  );
}
