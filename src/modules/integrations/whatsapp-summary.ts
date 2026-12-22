/**
 * Faixa de resumo de /integracoes/whatsapp. Função pura (sem banco): a página
 * lê os fatos e entrega aqui; aqui só se decide a frase, o tom e os problemas.
 */

export type WhatsappSummaryFacts = {
  /** Liberação do admin para o QR code (Evolution). */
  evolutionEnabled: boolean;
  /** Liberação do admin para a API oficial da Meta. */
  metaEnabled: boolean;
  /** Linha de QR da unidade; `externalId` preenchido = já foi conectada alguma vez. */
  evolutionRow: { status: string; externalId: string | null } | null;
  /** Linha da Meta da unidade (só vale com `metaEnabled`). */
  metaRow: { status: string } | null;
  /** Mensagens de clientes nos últimos 7 dias. */
  inboundLast7: number;
  /** O agente está ligado (não pausado). */
  agentEnabled: boolean;
};

export type WhatsappSummaryProblem = {
  id: "qr" | "meta";
  message: string;
  /** Âncora do cartão que resolve o problema. */
  href: "#whatsapp-qr" | "#whatsapp-meta";
  action: string;
};

export type WhatsappSummary = {
  tone: "success" | "warn" | "neutral";
  headline: string;
  problems: WhatsappSummaryProblem[];
  connectedCount: number;
};

function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

export function buildWhatsappSummary(f: WhatsappSummaryFacts): WhatsappSummary {
  // QR desligado pelo admin vale como fora, mesmo com a linha `connected` no banco.
  const qrConnected = f.evolutionEnabled && f.evolutionRow?.status === "connected";
  const metaConnected = f.metaEnabled && f.metaRow?.status === "connected";
  const connectedCount = Number(qrConnected) + Number(metaConnected);

  const problems: WhatsappSummaryProblem[] = [];
  if (f.evolutionEnabled && f.evolutionRow?.externalId && !qrConnected) {
    problems.push({
      id: "qr",
      message: "O número por QR code desconectou.",
      href: "#whatsapp-qr",
      action: "Reconectar o QR code",
    });
  }
  if (f.metaEnabled && f.metaRow && !metaConnected) {
    problems.push({
      id: "meta",
      message: "A API oficial da Meta está configurada, mas sem conexão.",
      href: "#whatsapp-meta",
      action: "Ver a conexão da Meta",
    });
  }

  if (connectedCount > 0) {
    const numbers = `${connectedCount} ${plural(connectedCount, "número", "números")}`;
    const received = `${f.inboundLast7} ${plural(f.inboundLast7, "mensagem recebida", "mensagens recebidas")} nos últimos 7 dias`;
    if (!f.agentEnabled) {
      return {
        tone: "warn",
        headline: `Agente pausado — ${numbers} conectado${connectedCount === 1 ? "" : "s"}, mas ninguém responde · ${received}`,
        problems,
        connectedCount,
      };
    }
    return {
      tone: problems.length > 0 ? "warn" : "success",
      headline: `Seu agente está respondendo por ${numbers} · ${received}`,
      problems,
      connectedCount,
    };
  }

  if (!f.evolutionEnabled && !f.metaEnabled) {
    return {
      tone: "neutral",
      headline: "Nenhuma conexão liberada para esta conta — fale com o suporte",
      problems,
      connectedCount,
    };
  }
  if (problems.length > 0) {
    return {
      tone: "warn",
      headline: "Nenhum número conectado — o agente não está atendendo",
      problems,
      connectedCount,
    };
  }
  return {
    tone: "neutral",
    headline: "Nenhum número conectado — conecte um abaixo para o agente atender",
    problems,
    connectedCount,
  };
}
