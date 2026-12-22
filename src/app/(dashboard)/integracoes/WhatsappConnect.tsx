"use client";

import type React from "react";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pause, Play, QrCode, RefreshCw, SlidersHorizontal, Unplug } from "lucide-react";
import { OPEN_NUMBER_RULES } from "./whatsapp-rules-event";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { StatusDot } from "@/components/ui/badge";
import { ConfirmButton } from "@/components/ui/confirm-dialog";
import { LoadingDots } from "@/components/ui/loading-dots";
import { connectWhatsapp, refreshWhatsappStatus } from "./actions";
import { disconnectWhatsapp, setWhatsappAgentReplies } from "./whatsapp-control-actions";
import { phoneLabel } from "@/lib/format";
import { NUMBER_ROW_GRID } from "./number-row-grid";
import { WhatsappControls } from "./WhatsappControls";
import {
  QR_FAILURE_FALLBACK,
  connectCopy,
  formatCountdown,
  resolveConnectView,
} from "./whatsapp-connect-view";

/**
 * De quanto em quanto tempo perguntamos ao provedor se o QR já foi lido — e,
 * na mesma resposta, buscamos o código ATUAL. Confortavelmente abaixo do giro
 * do WhatsApp: o que não pode acontecer é a tela exibir um código já morto.
 */
const POLL_MS = 5000;
/**
 * Validade do código NA TELA. O WhatsApp Web gira o QR a cada ~20s e invalida
 * o anterior na hora; o provedor não devolve essa expiração, então contamos
 * aqui. Antes o valor era 60s e o poll descartava o código novo que vinha
 * junto: passados ~20s a tela seguia mostrando um QR morto, com o contador
 * dizendo que faltava quase um minuto. Quem escaneava nessa janela levava
 * "não foi possível conectar o dispositivo" do lado do celular, sem nada na
 * tela sugerindo que o problema era o código velho.
 *
 * Como o poll renova a imagem a cada 5s, este contador hoje é só a rede de
 * segurança para quando o provedor para de mandar código novo.
 */
const QR_TTL_S = 25;

const STEPS = [
  <>
    Abra o <strong className="font-medium text-white">WhatsApp</strong> no celular.
  </>,
  <>
    Vá em <strong className="font-medium text-white">Aparelhos conectados</strong> (no menu ou nas
    configurações).
  </>,
  <>
    Toque em <strong className="font-medium text-white">Conectar aparelho</strong> e{" "}
    <strong className="font-medium text-white">leia o código</strong> ao lado.
  </>,
];

type CommonProps = {
  initialStatus: string;
  /** Sem Evolution API configurada não há o que conectar nem o que consultar. */
  configured: boolean;
  /** Desde quando o número está conectado (última mudança de status). */
  connectedSince?: string;
  /** Mensagens recebidas de clientes nos últimos 7 dias. */
  inboundLast7?: number;
  /** Telefone do número conectado (só dígitos), quando a Evolution informou. */
  phone?: string | null;
  /**
   * Gera o código sozinho ao abrir a tela. Desligado, espera o clique: numa conta
   * que só usa a API oficial, abrir a tela não pode criar uma instância na
   * Evolution nem gastar o limite de códigos dela.
   */
  autoStart?: boolean;
  /** SEG-07: a unidade do número; sem ela, a principal. */
  unitId?: string;
  /** Posição do número na unidade (o QR aceita vários); sem ela, o primeiro. */
  slot?: number;
  /** Lista de vários números: o número conectado vira uma linha só, com ações pequenas. */
  compact?: boolean;
  /** Nome do número (campo editável), no lugar do telefone, na linha compacta. */
  heading?: React.ReactNode;
  /** O agente responde por este número? (linha compacta: botão de pausar/retomar). */
  agentReplies?: boolean;
};

/**
 * `single` (padrão): o cartão é o WhatsApp inteiro da conta — conexão, atendimento
 * e bloqueios. `channel`: a conta tem as duas conexões, e este componente é só a
 * do QR code; atendimento e bloqueios são da conta e vivem num cartão à parte.
 */
type Props = CommonProps &
  (
    | {
        layout?: "single";
        /** Agente que atende o número (o principal, ou o mais antigo). */
        agentName: string;
        agentEnabled: boolean;
        /** Se o agente ignora mensagens de grupos do WhatsApp. */
        ignoreGroups: boolean;
        /** Números que o agente ignora por completo (ver modules/whatsapp/blocklist). */
      }
    | { layout: "channel" }
  );

/**
 * Conexão do número. A tela é orientada a estado: conectada, ela não tem motivo
 * para mostrar código nenhum; desconectada, o código é a única coisa que importa
 * — e por isso é gerado sozinho, sem exigir um clique antes.
 */
export function WhatsappConnect(props: Props) {
  const { initialStatus, configured, connectedSince, inboundLast7, phone, autoStart = true, unitId, slot = 0, compact = false, heading, agentReplies = true } = props;
  const router = useRouter();
  const [status, setStatus] = useState(initialStatus);
  const [qr, setQr] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [agentOn, setAgentOn] = useState(agentReplies);
  const autoRan = useRef(false);
  // Já esteve conectado nesta tela e o status voltou a "desconectado" sem que a
  // pessoa tenha pedido a troca do número: é queda, não primeira conexão.
  const [wasConnected] = useState(initialStatus === "connected" || Boolean(connectedSince));

  // Todo o `setState` fica depois do `await`: chamar `setError(null)` de forma
  // síncrona aqui faria a chamada automática de montagem cair na regra
  // `react-hooks/set-state-in-effect` (cascata de renders no efeito).
  const run = useCallback((action: typeof connectWhatsapp) => {
    start(async () => {
      const res = await action(unitId, slot);
      if (!res.ok) {
        setError(res.error ?? QR_FAILURE_FALLBACK);
        return;
      }
      setError(null);
      setNotice(res.notice ?? null);
      if (res.status) setStatus(res.status);
      setQr(res.qrCode ?? null);
      if (res.qrCode) setSecondsLeft(QR_TTL_S);
    });
  }, [unitId, slot]);

  // Gera o código sozinho ao abrir a tela. Era um clique a mais para fazer a
  // única coisa pela qual a pessoa entrou aqui.
  useEffect(() => {
    if (autoRan.current || !configured || !autoStart) return;
    if (initialStatus === "connected") return;
    autoRan.current = true;
    run(connectWhatsapp);
  }, [autoStart, configured, initialStatus, run]);

  // Conta a validade do código na tela, em vez de deixá-lo expirar em silêncio.
  useEffect(() => {
    if (!qr || secondsLeft <= 0) return;
    const id = setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [qr, secondsLeft]);

  // Enquanto o código é válido, confere sozinho se já foi lido — quem escaneia
  // não precisa voltar ao computador para clicar em nada.
  useEffect(() => {
    if (!configured || !qr || secondsLeft <= 0 || status === "connected") return;
    const id = setInterval(() => {
      void refreshWhatsappStatus(unitId, slot).then((res) => {
        if (!res.ok) return;
        if (res.status) setStatus(res.status);
        // O código ATUAL vem nesta mesma resposta. Descartá-lo (o que a tela
        // fazia) deixava o QR velho no ar depois do giro do WhatsApp.
        if (res.qrCode) {
          setQr(res.qrCode);
          setSecondsLeft(QR_TTL_S);
        }
      });
    }, POLL_MS);
    return () => clearInterval(id);
  }, [configured, qr, secondsLeft, status, unitId, slot]);

  const expired = Boolean(qr) && secondsLeft <= 0;
  const dropped = wasConnected && status !== "connected";
  const view = resolveConnectView({
    status,
    configured,
    hasQr: Boolean(qr),
    expired,
    pending,
    dropped,
  });
  const copy = connectCopy(view, Boolean(error) && !qr);

  return (
    <>
      {view === "connected" && compact ? (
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
              onClick={() => run(refreshWhatsappStatus)}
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
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await setWhatsappAgentReplies("evolution", !agentOn, unitId, slot);
                  if (!res.ok) {
                    setError(res.error ?? "Não foi possível alterar.");
                    return;
                  }
                  setError(null);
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
              disabled={pending}
              confirm={{
                title: "Desconectar o número?",
                description:
                  "O WhatsApp sai do ar e para de receber mensagens. O agente volta a atender quando você conectar o número de novo.",
                confirmLabel: "Desconectar",
                tone: "danger",
              }}
              onConfirm={async () => {
                const res = await disconnectWhatsapp("evolution", unitId, slot);
                if (!res.ok) setError(res.error ?? "Não foi possível desconectar.");
                router.refresh();
              }}
            >
              <Unplug size={16} aria-hidden />
            </ConfirmButton>
          </div>
          <div aria-live="polite" className="col-span-full">{error && <Alert tone="danger">{error}</Alert>}</div>
        </div>
      ) : view === "connected" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <p className="font-display text-xl font-semibold text-white">
              {phone ? phoneLabel(phone) : "Seu número"} está atendendo
            </p>
            {connectedSince && (
              <p className="text-sm text-white/70">conectado desde {connectedSince}</p>
            )}
          </div>

          {inboundLast7 !== undefined && (
            <p className="text-sm text-white/70">
              <span className="font-mono tabular-nums text-white">{inboundLast7}</span>{" "}
              {inboundLast7 === 1 ? "mensagem recebida" : "mensagens recebidas"} de clientes nos
              últimos 7 dias.
            </p>
          )}

          <div aria-live="polite">{error && <Alert tone="danger">{error}</Alert>}</div>

          <div className="flex flex-wrap gap-2 border-t border-white/10 pt-4">
            <Button
              variant="outline"
              onClick={() => run(refreshWhatsappStatus)}
              loading={pending}
              loadingLabel="Verificando"
            >
              Verificar conexão
            </Button>
            {/* Troca o número de propósito: derruba a sessão que está atendendo. */}
            {props.layout === "channel" && (
              <ConfirmButton
                variant="ghost"
                disabled={pending}
                confirm={{
                  title: "Desconectar o número?",
                  description:
                    "O WhatsApp sai do ar e para de receber mensagens. O agente volta a atender quando você conectar o número de novo.",
                  confirmLabel: "Desconectar",
                  tone: "danger",
                }}
                onConfirm={async () => {
                  const res = await disconnectWhatsapp("evolution", unitId, slot);
                  if (!res.ok) setError(res.error ?? "Não foi possível desconectar.");
                  router.refresh();
                }}
              >
                Desconectar
              </ConfirmButton>
            )}
          </div>
        </div>
      ) : (
        <div className={compact ? "space-y-5" : undefined}>
        {compact && (
          // Número ainda sem conexão: a mesma linha da tabela, com o código embaixo.
          <div className={`${NUMBER_ROW_GRID} items-center gap-x-4 gap-y-1`}>
            <div className="relative flex min-w-0 flex-wrap items-center justify-center gap-x-2">
              <p className="text-sm font-semibold text-white">{phone ? phoneLabel(phone) : "Novo número"}</p>
              <span className="md:absolute md:left-full md:top-1/2 md:ml-1 md:-translate-y-1/2">{heading}</span>
            </div>
            <p className="text-center text-sm text-white/70">—</p>
            <div className="flex justify-center">
              <StatusDot tone="warn">{view === "waiting" ? "Aguardando leitura" : "Não conectado"}</StatusDot>
            </div>
            <div className="flex items-center justify-center gap-1">
              <Button
                size="icon"
                variant="ghost"
                title="Regras deste número"
                aria-label="Regras deste número"
                onClick={() => window.dispatchEvent(new CustomEvent(OPEN_NUMBER_RULES, { detail: slot }))}
              >
                <SlidersHorizontal size={16} aria-hidden />
              </Button>
            </div>
          </div>
        )}
        <div className="grid gap-6 md:grid-cols-[auto_minmax(0,1fr)] md:items-start">
          <div className="mx-auto w-fit md:mx-0">
            <div className="flex h-[264px] w-[264px] items-center justify-center rounded-surface bg-white p-3">
              {view === "waiting" && qr ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={qr.startsWith("data:") ? qr : `data:image/png;base64,${qr}`}
                  alt="Código para conectar o WhatsApp"
                  width={240}
                  height={240}
                />
              ) : (
                // `text-neutral` no container: os pontos usam `bg-current` e ficariam
                // brancos-no-branco herdando a cor do painel escuro.
                <div className="px-6 text-center text-neutral">
                  {view === "loading" ? (
                    <>
                      <LoadingDots size={6} label={null} />
                      <p className="mt-3 text-sm">Gerando seu código…</p>
                      <p className="mt-1 text-xs text-neutral/70">Leva alguns segundos.</p>
                    </>
                  ) : (
                    // A mensagem fica no título ao lado; aqui só o espaço do código.
                    <QrCode size={72} aria-hidden strokeWidth={1.25} className="mx-auto text-neutral/35" />
                  )}
                </div>
              )}
            </div>

            <div aria-live="polite" role="status" className="mt-3 text-center md:text-left">
              {view === "waiting" ? (
                <p className="font-mono text-micro uppercase tracking-[0.15em] text-white/60">
                  muda em {formatCountdown(secondsLeft)} · aguardando leitura
                </p>
              ) : null}
            </div>
          </div>

          <div className="space-y-6">
            <div aria-live="polite" className="space-y-1">
              <p className="font-display text-lg font-semibold text-white">{copy.heading}</p>
              {copy.hint && <p className="max-w-prose text-sm text-white/65">{copy.hint}</p>}
            </div>

            <ol className="space-y-3 text-sm text-white/80">
              {STEPS.map((text, i) => (
                <li key={i} className="flex gap-3">
                  <span
                    aria-hidden
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-iris font-mono text-xs font-semibold text-white"
                  >
                    {i + 1}
                  </span>
                  <span>{text}</span>
                </li>
              ))}
            </ol>

            <div aria-live="polite" className="space-y-3">
              {notice && <Alert tone="warn">{notice}</Alert>}
              {error && <Alert tone="danger">{error}</Alert>}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => run(connectWhatsapp)}
                loading={pending}
                loadingLabel="Gerando o código"
                disabled={!configured}
                variant={copy.primaryIsMain ? "default" : "outline"}
              >
                {copy.primaryLabel}
              </Button>
              <Button
                variant="ghost"
                onClick={() => run(refreshWhatsappStatus)}
                disabled={pending || !configured}
              >
                Já escaneei, verificar
              </Button>
            </div>
          </div>
        </div>
        </div>
      )}

      {props.layout !== "channel" && (
        <WhatsappControls
          connected={status === "connected"}
          agentName={props.agentName}
          agentEnabled={props.agentEnabled}
          ignoreGroups={props.ignoreGroups}
          unitId={unitId}
        />
      )}
    </>
  );
}
