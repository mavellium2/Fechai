import { after } from "next/server";
import { verifyInstagramHandshakeToken, verifyInstagramSignature } from "@/modules/instagram/config";
import { processIncomingInstagram } from "@/modules/instagram/process-incoming";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 1024 * 1024;

/** Handshake de inscrição do webhook (hub.challenge). */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  if (q.get("hub.mode") !== "subscribe" || !verifyInstagramHandshakeToken(q.get("hub.verify_token")))
    return new Response("Forbidden", { status: 403 });
  return new Response(q.get("hub.challenge") ?? "", {
    headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" },
  });
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Eventos do Direct. A assinatura é conferida sobre os bytes crus ANTES de
 * interpretar o JSON; depois responde 200 e processa em segundo plano.
 */
export async function POST(req: Request) {
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) return Response.json({ error: "corpo grande demais" }, { status: 413 });
  const raw = await req.text();
  if (Buffer.byteLength(raw) > MAX_BODY_BYTES) return Response.json({ error: "corpo grande demais" }, { status: 413 });
  if (!verifyInstagramSignature(raw, req.headers.get("x-hub-signature-256")))
    return Response.json({ error: "assinatura inválida" }, { status: 401 });

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return Response.json({ error: "evento inválido" }, { status: 400 });
  }
  if (!isObject(payload) || payload.object !== "instagram" || !Array.isArray(payload.entry))
    return Response.json({ ok: true });

  after(async () => {
    for (const entry of payload.entry as unknown[]) {
      if (!isObject(entry) || typeof entry.id !== "string" || !Array.isArray(entry.messaging)) continue;
      for (const event of entry.messaging) {
        if (!isObject(event)) continue;
        const message = isObject(event.message) ? event.message : null;
        // Só mensagens recebidas: eco, leitura, reação e entrega ficam de fora.
        if (!message || message.is_echo === true) continue;
        try {
          // Repassa o evento (inclusive anexos, que o motor trata como mídia não suportada).
          await processIncomingInstagram({ ...payload, entry: [{ ...entry, messaging: [event] }] });
        } catch {
          // Nunca registrar o conteúdo da mensagem; a Meta reenvia se não houve 200.
          console.error("[instagram] falha ao processar evento do webhook");
        }
      }
    }
  });
  return Response.json({ ok: true });
}
