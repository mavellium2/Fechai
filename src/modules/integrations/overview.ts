/**
 * Estado dos cartões e alertas da visão geral de Integrações. Função pura: a
 * página lê o banco e entrega os fatos; aqui só se decide o que mostrar.
 */
import { INTEGRATION_ROUTES } from "./routes";

export type IntegrationState = "connected" | "disconnected" | "attention" | "disabled";

export type IntegrationId = "qr" | "meta" | "widget" | "google" | "apple" | "clinicorp" | "bitrix24" | "instagram";

export type CardStatus = {
  state: IntegrationState;
  /** Texto curto sob o estado (ex.: "Aguardando leitura"). */
  detail?: string;
  /** `false` = sem botão: o usuário não pode ligar sozinho (admin desativou, falta configuração do servidor). */
  actionable: boolean;
};

/** Dias de acesso do Instagram que ainda faltam; abaixo disso o cartão pede atenção. */
export const INSTAGRAM_TOKEN_WARN_DAYS = 10;

/** Dias inteiros até a validade (arredonda para cima); `null` sem data. Negativo/zero = vencido. */
export function daysUntil(date: Date | null, now: Date = new Date()): number | null {
  if (!date) return null;
  return Math.ceil((date.getTime() - now.getTime()) / 86_400_000);
}

export type OverviewAlert = { id: IntegrationId; message: string; href: string };

export type OverviewFacts = {
  /** Liberação do admin para o QR code (Evolution). */
  evolutionEnabled: boolean;
  /** Liberação do admin para a API oficial da Meta. */
  metaEnabled: boolean;
  /** Linha de QR da unidade principal; `externalId` preenchido = já foi conectada alguma vez. */
  evolutionRow: { status: string; externalId: string | null } | null;
  metaRow: { status: string } | null;
  widgetEnabled: boolean;
  google: { featureEnabled: boolean; serverConfigured: boolean; connected: boolean };
  apple: { featureEnabled: boolean; serverConfigured: boolean; connected: boolean; hasError: boolean };
  clinicorp: { featureEnabled: boolean; serverConfigured: boolean; connected: boolean; hasError: boolean };
  /** Instagram Direct da unidade principal; `status: null` = nunca conectou. */
  instagram: {
    serverConfigured: boolean;
    status: "connected" | "disconnected" | "error" | null;
    /** Dias até o acesso vencer (`daysUntil`); `null` = sem data. */
    expiresInDays: number | null;
  };
  bitrix: {
    connected: boolean;
    enabled: boolean;
    errors: string[];
    uncertain: unknown[];
  } | null;
};

export type Overview = {
  cards: Record<IntegrationId, CardStatus>;
  alerts: OverviewAlert[];
};

function calendarCard(c: {
  featureEnabled: boolean;
  serverConfigured: boolean;
  connected: boolean;
  hasError?: boolean;
}): CardStatus {
  if (!c.serverConfigured) return { state: "disabled", detail: "Indisponível nesta instalação", actionable: false };
  // Desligado aqui é escolha da conta (o toggle fica na sub-rota): dá para ativar.
  if (!c.featureEnabled) return { state: "disabled", actionable: true };
  if (!c.connected) return { state: "disconnected", actionable: true };
  if (c.hasError) return { state: "attention", detail: "Última sincronização falhou", actionable: true };
  return { state: "connected", actionable: true };
}

type CardWithAlert = { card: CardStatus; alert?: OverviewAlert };

function bitrixCard(b: OverviewFacts["bitrix"]): CardWithAlert {
  if (!b || !b.connected) return { card: { state: "disconnected", actionable: true } };
  if (b.errors.length > 0 || b.uncertain.length > 0) {
    return {
      card: { state: "attention", detail: "Há envios com erro ou a confirmar", actionable: true },
      alert: {
        id: "bitrix24",
        message:
          b.uncertain.length > 0
            ? "O Bitrix24 tem envios que precisam da sua confirmação."
            : "O Bitrix24 tem envios com erro aguardando nova tentativa.",
        href: INTEGRATION_ROUTES.bitrix24,
      },
    };
  }
  if (!b.enabled) return { card: { state: "disconnected", detail: "Pausado", actionable: true } };
  return { card: { state: "connected", actionable: true } };
}

function instagramCard(ig: OverviewFacts["instagram"]): CardWithAlert {
  if (!ig.serverConfigured) {
    return { card: { state: "disabled", detail: "Indisponível nesta instalação", actionable: false } };
  }
  if (ig.status !== "connected" && ig.status !== "error") return { card: { state: "disconnected", actionable: true } };
  if (ig.status === "error") {
    return {
      card: { state: "attention", detail: "Acesso recusado — reconecte", actionable: true },
      alert: {
        id: "instagram",
        message: "O Instagram Direct perdeu o acesso e o agente não está respondendo por ele.",
        href: INTEGRATION_ROUTES.instagram,
      },
    };
  }
  if (ig.expiresInDays !== null && ig.expiresInDays <= INSTAGRAM_TOKEN_WARN_DAYS) {
    const expired = ig.expiresInDays <= 0;
    return {
      card: {
        state: "attention",
        detail: expired
          ? "O acesso venceu — reconecte"
          : `O acesso vence em ${ig.expiresInDays} ${ig.expiresInDays === 1 ? "dia" : "dias"}`,
        actionable: true,
      },
      alert: {
        id: "instagram",
        message: expired
          ? "O acesso ao Instagram Direct venceu. Reconecte para o agente voltar a responder."
          : "O acesso ao Instagram Direct vai vencer em breve. Reconecte para não interromper o atendimento.",
        href: INTEGRATION_ROUTES.instagram,
      },
    };
  }
  return { card: { state: "connected", actionable: true } };
}

export function buildOverview(f: OverviewFacts): Overview {
  const alerts: OverviewAlert[] = [];

  // QR: desligado pelo admin vence tudo (a linha segue `connected` no banco, mas para a conta está fora).
  let qr: CardStatus;
  if (!f.evolutionEnabled) {
    qr = { state: "disabled", detail: "Desativado pelo administrador", actionable: false };
  } else if (f.evolutionRow?.status === "connected") {
    qr = { state: "connected", actionable: true };
  } else if (f.evolutionRow?.externalId) {
    // Já conectou um dia e caiu: precisa de ação (reler o QR).
    qr = { state: "attention", detail: "Desconectado — leia o código de novo", actionable: true };
    alerts.push({
      id: "qr",
      message: "O WhatsApp por QR code desconectou e o agente não está respondendo por ele.",
      href: INTEGRATION_ROUTES.whatsapp,
    });
  } else {
    qr = {
      state: "disconnected",
      detail: f.evolutionRow?.status === "pending_qr" ? "Aguardando leitura" : undefined,
      actionable: true,
    };
  }

  let meta: CardStatus;
  if (!f.metaEnabled) {
    meta = { state: "disabled", actionable: false };
  } else if (!f.metaRow) {
    meta = { state: "disconnected", actionable: true };
  } else if (f.metaRow.status === "connected") {
    meta = { state: "connected", actionable: true };
  } else {
    meta = { state: "attention", detail: "Conexão incompleta ou caiu", actionable: true };
    alerts.push({
      id: "meta",
      message: "A API oficial da Meta está configurada, mas não está conectada.",
      href: INTEGRATION_ROUTES.whatsappOficial,
    });
  }

  const widget: CardStatus = f.widgetEnabled
    ? { state: "connected", actionable: true }
    : { state: "disconnected", actionable: true };

  const google = calendarCard(f.google);
  const apple = calendarCard(f.apple);
  const clinicorp = calendarCard(f.clinicorp);
  if (apple.state === "attention") {
    alerts.push({
      id: "apple",
      message: "O Calendário da Apple teve um erro na última sincronização.",
      href: INTEGRATION_ROUTES.apple,
    });
  }
  if (clinicorp.state === "attention") {
    alerts.push({
      id: "clinicorp",
      message: "O Clinicorp teve um erro na última sincronização.",
      href: INTEGRATION_ROUTES.clinicorp,
    });
  }

  const bitrix24 = bitrixCard(f.bitrix);
  if (bitrix24.alert) alerts.push(bitrix24.alert);

  const instagram = instagramCard(f.instagram);
  if (instagram.alert) alerts.push(instagram.alert);

  return {
    cards: { qr, meta, widget, instagram: instagram.card, google, apple, clinicorp, bitrix24: bitrix24.card },
    alerts,
  };
}
