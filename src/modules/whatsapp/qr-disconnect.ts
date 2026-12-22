/** Somente motivos da sessão WhatsApp. Um HTTP 401/403 da API não entra aqui. */
export type QrCause = "banido" | "logout" | "desconectado";

export function qrCause(data: {
  statusReason?: unknown;
  disconnectionReasonCode?: unknown;
  reason?: unknown;
  state?: unknown;
}): QrCause {
  const reason = String(data.statusReason ?? data.disconnectionReasonCode ?? data.reason ?? data.state).toLowerCase();
  if (["403", "forbidden", "banned", "banido", "account_banned"].includes(reason)) return "banido";
  if (["401", "loggedout", "logged_out", "logout", "device_removed"].includes(reason)) return "logout";
  return "desconectado";
}

export function pairedPhone(value: unknown) {
  if (typeof value !== "string") return null;
  return /^([1-9]\d{7,14})(?::\d+)?@(s\.whatsapp\.net|c\.us)$/.exec(value)?.[1] ?? null;
}

/** O evento só complementa a próxima leitura ao vivo, inclusive se ela devolver 404. */
export function qrConnectionSignal(payload: unknown, now = new Date()) {
  const event = payload as {
    event?: string;
    instance?: string;
    data?: { state?: string; wuid?: string; statusReason?: unknown };
    sender?: string;
    date_time?: string;
  } | null;
  if (typeof event?.event !== "string" || event.event.toLowerCase().replace("_", ".") !== "connection.update" ||
      typeof event.instance !== "string" || !event.instance || !event.data) return null;
  const { data } = event;
  if (data.state !== "open" && data.state !== "close" && data.state !== "closed") return null;
  const phone = pairedPhone(data.wuid) ?? pairedPhone(event.sender);
  const at = event.date_time ? new Date(event.date_time) : now;
  if (!Number.isFinite(at.getTime()) || Math.abs(now.getTime() - at.getTime()) > 300_000) return null;
  return {
    externalId: event.instance,
    data: {
      qrCloseAt: at,
      qrCloseKind: data.state === "open" ? null : qrCause(data),
      ...(phone ? { qrPhone: phone } : {}),
    },
  };
}
