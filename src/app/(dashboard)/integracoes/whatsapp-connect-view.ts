/**
 * Lógica pura de apresentação do cartão do número por QR code. Não toca na
 * geração do código nem no polling: só decide qual estado e quais textos mostrar.
 */

export type ConnectView =
  | "connected"
  | "unavailable"
  | "waiting"
  | "loading"
  | "expired"
  | "dropped"
  | "idle";

export type ConnectViewInput = {
  status: string;
  configured: boolean;
  hasQr: boolean;
  expired: boolean;
  pending: boolean;
  /** O número já esteve conectado e deixou de estar (queda, não primeira conexão). */
  dropped: boolean;
};

export function resolveConnectView(i: ConnectViewInput): ConnectView {
  if (i.status === "connected") return "connected";
  if (!i.configured) return "unavailable";
  if (i.hasQr && !i.expired) return "waiting";
  if (i.pending) return "loading";
  if (i.expired) return "expired";
  if (i.dropped) return "dropped";
  return "idle";
}

/** "0:07" — o contador do código na tela. */
export function formatCountdown(secondsLeft: number): string {
  const s = Math.max(0, Math.floor(secondsLeft));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export type ConnectCopy = {
  /** Título do bloco de instruções; vazio quando não há o que dizer. */
  heading: string;
  /** Texto de apoio logo abaixo do título. */
  hint: string;
  /** Rótulo do botão principal. */
  primaryLabel: string;
  /** O botão principal é a ação de destaque (preenchido)? */
  primaryIsMain: boolean;
};

export function connectCopy(view: ConnectView, hasError: boolean): ConnectCopy {
  switch (view) {
    case "dropped":
      return {
        heading: "O número saiu do Fechai",
        hint: "A conexão com o WhatsApp caiu e o agente não está respondendo por ele. Reconecte lendo o código no celular — suas conversas continuam aqui.",
        primaryLabel: "Reconectar",
        primaryIsMain: true,
      };
    case "expired":
      return {
        heading: "O código expirou",
        hint: "Gere um novo para continuar.",
        primaryLabel: "Gerar código",
        primaryIsMain: true,
      };
    case "waiting":
      return {
        heading: "Aguardando a leitura",
        hint: "O código muda sozinho a cada poucos segundos. Se o celular disser que não foi possível conectar, espere o novo código aparecer e leia de novo.",
        primaryLabel: "Gerar novo código",
        primaryIsMain: false,
      };
    case "loading":
      return {
        heading: "Gerando seu código",
        hint: "Pode levar alguns segundos. Não precisa recarregar a página.",
        primaryLabel: "Gerar código",
        primaryIsMain: true,
      };
    case "unavailable":
      return {
        heading: "Conexão indisponível",
        hint: "A conexão por QR code não está disponível neste ambiente.",
        primaryLabel: "Gerar código",
        primaryIsMain: true,
      };
    default:
      return {
        heading: "Conecte lendo o código",
        hint: "Gere um código para conectar seu número.",
        primaryLabel: hasError ? "Tentar de novo" : "Gerar código",
        primaryIsMain: true,
      };
  }
}

/** Texto curto de erro de geração quando a mensagem do servidor vier vazia. */
export const QR_FAILURE_FALLBACK =
  "Não conseguimos gerar o código agora. Aguarde alguns segundos e tente de novo.";

/** Texto no lugar do QR quando não há código para mostrar. */
export function placeholderText(view: ConnectView, configured: boolean): string {
  if (view === "expired") return "O código expirou. Gere um novo para continuar.";
  if (view === "dropped") return "Reconecte para gerar um código novo.";
  return configured ? "Gere um código para conectar seu número." : "Conexão indisponível neste ambiente.";
}
