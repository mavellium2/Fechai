"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck } from "lucide-react";
import { MetaEmbeddedSignup } from "@/app/(dashboard)/integracoes/MetaEmbeddedSignup";
import { WhatsappConnect } from "@/app/(dashboard)/integracoes/WhatsappConnect";
import { EmailConfirmationNotice } from "@/components/auth/EmailConfirmationNotice";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { LoadingDots } from "@/components/ui/loading-dots";
import { ToastProvider } from "@/components/ui/toast";
import { audienceOf } from "@/modules/agent-profile/fields";
import type { ConnectionState } from "@/modules/onboarding-chat/activation";
import { HELP_URL } from "@/modules/onboarding-chat/activation-help";
import type { StageProps } from "./types";

const POLL_MS = 5000;

async function call(action: "sync" | "activate" | "later" | "help") {
  try {
    const res = await fetch("/api/onboarding/whatsapp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const data = await res.json().catch(() => ({}));
    return res.ok ? { ok: true as const, data } : { ok: false as const, error: String(data.error ?? "Não deu certo. Tente de novo.") };
  } catch {
    return { ok: false as const, error: "Sem conexão. Tente de novo." };
  }
}

export function WhatsappStage({ profile, onStatus, onMessage }: StageProps) {
  const router = useRouter();
  const [state, setState] = useState<ConnectionState | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"activate" | "later" | null>(null);
  const [reconnect, setReconnect] = useState(false);

  const sync = useCallback(async () => {
    const res = await call("sync");
    if (!res.ok) return setError(res.error);
    const next = res.data.state as ConnectionState;
    setError("");
    setState(next);
    onStatus(next.status);
  }, [onStatus]);

  // O código QR e a janela da Meta gravam a conexão no servidor; aqui só se
  // pergunta de tempos em tempos se o número já entrou. A primeira pergunta
  // vem antes de mostrar a conexão, porque é ela que segura o agente desligado.
  const connected = state?.connected ?? false;
  useEffect(() => {
    if (connected) return;
    const first = setTimeout(sync, 0);
    const again = setInterval(sync, POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(again);
    };
  }, [connected, sync]);

  async function finish(action: "activate" | "later") {
    setBusy(action);
    setError("");
    const res = await call(action);
    if (res.ok) return router.push("/inicio");
    setError(res.error);
    setBusy(null);
  }

  async function askHelp() {
    const res = await call("help");
    if (res.ok) onMessage(res.data.message);
    else setError(res.error);
  }

  return (
    <section aria-labelledby="etapa-whatsapp" className="space-y-4 rounded-xl border border-ink/10 bg-white p-4">
      <h2 id="etapa-whatsapp" className="font-display text-xl font-semibold text-ink">
        {connected ? "WhatsApp conectado" : "Conectar o WhatsApp"}
      </h2>

      {error && <p role="alert" className="text-sm text-danger">{error}</p>}

      {!state ? (
        error ? (
          <Button type="button" variant="outline" size="sm" onClick={() => { setError(""); void sync(); }}>Tentar de novo</Button>
        ) : (
          <LoadingDots label="Verificando a conexão" />
        )
      ) : (
        <>
          {connected && (
            <div className="space-y-3">
              <p className="flex items-start gap-2 text-base text-ink">
                <CircleCheck aria-hidden className="mt-1 size-4 shrink-0 text-success" />
                O número está pronto, e o agente ainda está desligado.
              </p>
              <p className="max-w-prose text-base text-ink">
                <strong>Ao ativar, o agente passa a responder {audienceOf(profile.niche)} reais</strong> que escreverem nesse número, a
                qualquer hora. Você pode desligá-lo depois em Agentes.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <Button type="button" variant="cta" loading={busy === "activate"} loadingLabel="Ativando" disabled={busy !== null} onClick={() => finish("activate")}>
                  Ativar o agente
                </Button>
                <Button type="button" variant="ghost" size="sm" aria-expanded={reconnect} onClick={() => setReconnect(!reconnect)}>
                  Reconectar ou trocar de número
                </Button>
              </div>
            </div>
          )}

          {(!connected || reconnect) &&
            (state.unconfirmedEmail ? (
              <EmailConfirmationNotice email={state.unconfirmedEmail} />
            ) : (
              <ConnectOptions state={state} />
            ))}
        </>
      )}

      <details className="text-sm text-neutral">
        <summary className="cursor-pointer rounded-lg font-medium text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris">
          O número já é usado no aplicativo WhatsApp Business?
        </summary>
        <p className="mt-2 max-w-prose">
          Dá para continuar usando o aplicativo no celular: pelo código QR o Fechai entra como mais um aparelho
          conectado, e pela API oficial, quando liberada, você confirma a conexão no próprio aplicativo. Na dúvida, peça
          ajuda antes.
        </p>
      </details>

      <div className="flex flex-wrap items-center gap-3 border-t border-ink/10 pt-4">
        <a href={HELP_URL} target="_blank" rel="noreferrer" onClick={askHelp} className={buttonVariants({ variant: "outline", size: "sm" })}>
          Quero ajuda da Mavellium
        </a>
        <Button type="button" variant="ghost" size="sm" loading={busy === "later"} loadingLabel="Abrindo o painel" disabled={busy !== null} onClick={() => finish("later")}>
          {connected ? "Ativar depois" : "Conectar depois"}
        </Button>
        <p className="w-full text-sm text-neutral">Se deixar para depois, o painel abre com o agente desligado.</p>
      </div>
    </section>
  );
}

/** Os mesmos componentes de /integracoes, que são desenhados para o fundo escuro do painel. */
function ConnectOptions({ state }: { state: ConnectionState }) {
  const { qr, meta } = state;
  if (!meta.enabled && !(qr.enabled && qr.configured)) {
    return <Alert tone="warn">A conexão do WhatsApp não está disponível agora. Peça ajuda à Mavellium.</Alert>;
  }
  return (
    <ToastProvider>
      <div data-surface="dark" className="space-y-6 rounded-xl bg-ink p-4">
        {meta.enabled && <MetaEmbeddedSignup config={meta.signup} hasCredentials={meta.hasCredentials} />}
        {qr.enabled && qr.configured && (
          // `autoStart` desligado: o código só é gerado quando a pessoa pede.
          <WhatsappConnect layout="channel" initialStatus="disconnected" configured autoStart={false} />
        )}
      </div>
    </ToastProvider>
  );
}
