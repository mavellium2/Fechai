import { QrCode } from "lucide-react";
import { LoadingDots } from "@/components/ui/loading-dots";
import { formatCountdown, type ConnectView } from "./whatsapp-connect-view";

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

/** O código na tela (ou o espaço dele) com o contador de validade embaixo. */
export function WhatsappQrImage({ view, qr, secondsLeft }: { view: ConnectView; qr: string | null; secondsLeft: number }) {
  return (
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
  );
}

/** Os três passos para ler o código no celular. */
export function WhatsappQrSteps() {
  return (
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
  );
}
