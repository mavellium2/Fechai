/**
 * Eventos de mensagem do webhook do Instagram, já normalizados. Sem banco: o
 * handler do webhook valida a assinatura, chama `parseInstagramMessaging` em
 * cada item de `entry[]` e entrega cada evento a `processIncomingInstagram`.
 */
export type InstagramAttachment = { type: string; url?: string };

export type InstagramMessagingEvent = {
  /** `entry.id`: a conta profissional (IG user id) que recebeu o evento. */
  entryId: string;
  /** Quem enviou. No eco (`isEcho`), é a própria conta. */
  senderId: string;
  /** Quem recebeu. No eco, é o contato. */
  recipientId: string;
  /** Milissegundos desde 1970, como a Meta entrega. */
  timestamp: number;
  mid: string;
  text?: string;
  attachments?: InstagramAttachment[];
  /** Mensagem enviada pela própria conta (app do Instagram ou API). */
  isEcho?: boolean;
  /** O contato apagou a mensagem. */
  isDeleted?: boolean;
};

const MAX_TEXT = 4000;

function str(value: unknown): string | null {
  if (typeof value === "string" && value) return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

type RawMessage = {
  mid?: unknown; text?: unknown; is_echo?: unknown; is_deleted?: unknown; is_unsupported?: unknown; attachments?: unknown;
};

function parseAttachments(m: RawMessage): InstagramAttachment[] {
  const attachments: InstagramAttachment[] = Array.isArray(m.attachments)
    ? m.attachments.flatMap((a): InstagramAttachment[] => {
        if (!a || typeof a !== "object") return [];
        const { type, payload } = a as { type?: unknown; payload?: { url?: unknown } };
        return [{ type: str(type) ?? "unknown", ...(str(payload?.url) && { url: str(payload?.url)! }) }];
      })
    : [];
  if (m.is_unsupported === true && !attachments.length) attachments.push({ type: "unsupported" });
  return attachments;
}

/** Um item de `messaging[]` → evento, ou `null` quando não é uma mensagem utilizável. */
function parseMessagingItem(entryId: string, item: unknown): InstagramMessagingEvent | null {
  if (!item || typeof item !== "object") return null;
  const row = item as {
    sender?: { id?: unknown }; recipient?: { id?: unknown }; timestamp?: unknown; message?: unknown;
  };
  const message = row.message;
  if (!message || typeof message !== "object") return null;
  const m = message as RawMessage;
  const mid = str(m.mid);
  const senderId = str(row.sender?.id);
  const recipientId = str(row.recipient?.id);
  if (!mid || !senderId || !recipientId) return null;

  const attachments = parseAttachments(m);
  const text = typeof m.text === "string" ? m.text.trim().slice(0, MAX_TEXT) : "";
  const timestamp = typeof row.timestamp === "number" && Number.isFinite(row.timestamp) ? row.timestamp : Date.now();
  return {
    entryId, senderId, recipientId, timestamp, mid,
    ...(text && { text }),
    ...(attachments.length && { attachments }),
    ...(m.is_echo === true && { isEcho: true }),
    ...(m.is_deleted === true && { isDeleted: true }),
  };
}

/**
 * Um item de `entry[]` do webhook → eventos de mensagem. Ignora o que não é
 * mensagem (leitura, reação, postback…) e o que vier malformado, sem lançar.
 */
export function parseInstagramMessaging(entry: unknown): InstagramMessagingEvent[] {
  if (!entry || typeof entry !== "object") return [];
  const raw = entry as { id?: unknown; messaging?: unknown };
  const entryId = str(raw.id);
  if (!entryId || !Array.isArray(raw.messaging)) return [];

  return raw.messaging.flatMap((item) => parseMessagingItem(entryId, item) ?? []);
}
