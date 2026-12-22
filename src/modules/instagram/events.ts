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

/**
 * Um item de `entry[]` do webhook → eventos de mensagem. Ignora o que não é
 * mensagem (leitura, reação, postback…) e o que vier malformado, sem lançar.
 */
export function parseInstagramMessaging(entry: unknown): InstagramMessagingEvent[] {
  if (!entry || typeof entry !== "object") return [];
  const raw = entry as { id?: unknown; messaging?: unknown };
  const entryId = str(raw.id);
  if (!entryId || !Array.isArray(raw.messaging)) return [];

  const events: InstagramMessagingEvent[] = [];
  for (const item of raw.messaging) {
    if (!item || typeof item !== "object") continue;
    const row = item as {
      sender?: { id?: unknown }; recipient?: { id?: unknown }; timestamp?: unknown; message?: unknown;
    };
    const message = row.message;
    if (!message || typeof message !== "object") continue;
    const m = message as {
      mid?: unknown; text?: unknown; is_echo?: unknown; is_deleted?: unknown; is_unsupported?: unknown; attachments?: unknown;
    };
    const mid = str(m.mid);
    const senderId = str(row.sender?.id);
    const recipientId = str(row.recipient?.id);
    if (!mid || !senderId || !recipientId) continue;

    const attachments: InstagramAttachment[] = Array.isArray(m.attachments)
      ? m.attachments.flatMap((a): InstagramAttachment[] => {
          if (!a || typeof a !== "object") return [];
          const { type, payload } = a as { type?: unknown; payload?: { url?: unknown } };
          return [{ type: str(type) ?? "unknown", ...(str(payload?.url) && { url: str(payload?.url)! }) }];
        })
      : [];
    if (m.is_unsupported === true && !attachments.length) attachments.push({ type: "unsupported" });

    const text = typeof m.text === "string" ? m.text.trim().slice(0, MAX_TEXT) : "";
    const timestamp = typeof row.timestamp === "number" && Number.isFinite(row.timestamp) ? row.timestamp : Date.now();
    events.push({
      entryId, senderId, recipientId, timestamp, mid,
      ...(text && { text }),
      ...(attachments.length && { attachments }),
      ...(m.is_echo === true && { isEcho: true }),
      ...(m.is_deleted === true && { isDeleted: true }),
    });
  }
  return events;
}
