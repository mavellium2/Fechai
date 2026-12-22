import { instagramAppConfig } from "./config";

/**
 * Cliente fino da API do Instagram com login do Instagram (graph.instagram.com).
 * Nunca registra token, código OAuth, URL com credencial nem corpo da resposta.
 */

export type InstagramErrorCode = "window" | "token" | "rate" | "config" | "other";

export class InstagramGraphError extends Error {
  readonly code: InstagramErrorCode;
  readonly status: number | null;
  constructor(code: InstagramErrorCode, message: string, status: number | null = null) {
    super(message);
    this.name = "InstagramGraphError";
    this.code = code;
    this.status = status;
  }
}

const TIMEOUT_MS = 15_000;
const GRAPH = "https://graph.instagram.com";
const OAUTH_TOKEN_URL = "https://api.instagram.com/oauth/access_token";

/** Limite do Direct: 1000 bytes UTF-8 por mensagem de texto. */
export const INSTAGRAM_TEXT_MAX_BYTES = 1000;

const MESSAGES: Record<InstagramErrorCode, string> = {
  window: "A janela de 24 horas para responder esta pessoa já expirou.",
  token: "O acesso à conta do Instagram expirou ou foi revogado. Reconecte a conta.",
  rate: "O Instagram limitou os envios por agora. Tente novamente em instantes.",
  config: "A integração com o Instagram não está configurada nesta instalação.",
  other: "O Instagram recusou ou não concluiu a solicitação.",
};

type MetaErrorBody = { error?: { code?: number; error_subcode?: number; message?: string; type?: string } };

/** Traduz o erro da Meta para um código nosso. Pura, sem rede. */
export function classifyInstagramError(status: number, body: unknown): InstagramErrorCode {
  const error = (body as MetaErrorBody | null)?.error;
  const code = Number(error?.code);
  const subcode = Number(error?.error_subcode);
  const message = typeof error?.message === "string" ? error.message : "";
  if (
    (code === 10 && subcode === 2534022) ||
    /outside of allowed window|allowed window|fora da janela|24.?hour/i.test(message)
  )
    return "window";
  if (code === 190 || status === 401) return "token";
  if ([4, 17, 32, 613].includes(code) || status === 429) return "rate";
  return "other";
}

function graphError(status: number, body: unknown): InstagramGraphError {
  const code = classifyInstagramError(status, body);
  return new InstagramGraphError(code, MESSAGES[code], status);
}

function appConfig() {
  const config = instagramAppConfig();
  if (!config) throw new InstagramGraphError("config", MESSAGES.config);
  return config;
}

async function request(url: string, init: RequestInit = {}): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  } catch {
    // Não repassa a causa: a URL pode carregar credencial.
    throw new InstagramGraphError("other", "Não foi possível falar com o Instagram. Tente novamente.");
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    /* Corpo vazio ou não JSON. */
  }
  if (!response.ok || (body && typeof body === "object" && "error" in body && (body as MetaErrorBody).error))
    throw graphError(response.status, body);
  return body;
}

const bearer = (token: string): HeadersInit => ({ Authorization: `Bearer ${token}` });
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : typeof v === "number" ? String(v) : undefined);

/** Troca o `code` do OAuth por um token curto (1 h). */
export async function exchangeCode(code: string, redirectUri: string): Promise<{ accessToken: string; userId: string | null }> {
  const config = appConfig();
  const form = new URLSearchParams({
    client_id: config.appId,
    client_secret: config.appSecret,
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
    // A Meta anexa "#_" ao código no redirecionamento.
    code: code.replace(/#_$/, ""),
  });
  const body = obj(await request(OAUTH_TOKEN_URL, { method: "POST", body: form }));
  // A resposta vem como { data: [{...}] } ou direta, conforme a versão.
  const first = Array.isArray(body.data) ? obj(body.data[0]) : body;
  const accessToken = str(first.access_token);
  if (!accessToken) throw new InstagramGraphError("other", MESSAGES.other);
  return { accessToken, userId: str(first.user_id) ?? null };
}

/** Token curto → token de longa duração (60 dias). */
export async function longLivedToken(shortToken: string): Promise<{ accessToken: string; expiresInSeconds: number }> {
  const config = appConfig();
  const qs = new URLSearchParams({ grant_type: "ig_exchange_token", client_secret: config.appSecret, access_token: shortToken });
  return tokenResult(await request(`${GRAPH}/access_token?${qs}`));
}

/** Renova um token de longa duração por mais 60 dias. */
export async function refreshToken(token: string): Promise<{ accessToken: string; expiresInSeconds: number }> {
  const qs = new URLSearchParams({ grant_type: "ig_refresh_token", access_token: token });
  return tokenResult(await request(`${GRAPH}/refresh_access_token?${qs}`));
}

function tokenResult(raw: unknown) {
  const body = obj(raw);
  const accessToken = str(body.access_token);
  if (!accessToken) throw new InstagramGraphError("other", MESSAGES.other);
  const expires = Number(body.expires_in);
  return { accessToken, expiresInSeconds: Number.isFinite(expires) && expires > 0 ? expires : 60 * 24 * 3600 };
}

export async function getOwnProfile(token: string): Promise<{ igUserId: string; username: string | null }> {
  const body = obj(await request(`${GRAPH}/${appConfig().version}/me?fields=user_id,username`, { headers: bearer(token) }));
  const igUserId = str(body.user_id) ?? str(body.id);
  if (!igUserId || !/^\d{5,30}$/.test(igUserId)) throw new InstagramGraphError("other", MESSAGES.other);
  return { igUserId, username: str(body.username) ?? null };
}

export async function getUserProfile(
  token: string,
  igsid: string,
): Promise<{ name?: string; username?: string; profilePic?: string }> {
  if (!/^\d{5,30}$/.test(igsid)) throw new InstagramGraphError("other", MESSAGES.other);
  const body = obj(
    await request(`${GRAPH}/${appConfig().version}/${igsid}?fields=name,username,profile_pic`, { headers: bearer(token) }),
  );
  return { name: str(body.name), username: str(body.username), profilePic: str(body.profile_pic) };
}

/** Assina os eventos de mensagem da conta no webhook do app. */
export async function subscribeWebhooks(token: string, igUserId: string): Promise<void> {
  if (!/^\d{5,30}$/.test(igUserId)) throw new InstagramGraphError("other", MESSAGES.other);
  await request(`${GRAPH}/${appConfig().version}/${igUserId}/subscribed_apps?subscribed_fields=messages`, {
    method: "POST",
    headers: bearer(token),
  });
}

const encoder = new TextEncoder();
const bytes = (s: string) => encoder.encode(s).length;

/** Corta uma frase maior que o limite por pontos de código, sem partir caractere. */
function hardSplit(text: string, max: number): string[] {
  const parts: string[] = [];
  let current = "";
  for (const char of text) {
    if (bytes(current + char) > max) {
      parts.push(current);
      current = "";
    }
    current += char;
  }
  if (current) parts.push(current);
  return parts;
}

/**
 * Divide o texto em partes de até `max` bytes UTF-8, preferindo parágrafo e depois
 * frase, e só no limite corta no meio. Sem partes vazias.
 */
export function splitInstagramText(text: string, max = INSTAGRAM_TEXT_MAX_BYTES): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (bytes(clean) <= max) return [clean];
  const units: string[] = [];
  for (const paragraph of clean.split(/\n{2,}/)) {
    const p = paragraph.trim();
    if (!p) continue;
    if (bytes(p) <= max) {
      units.push(p);
      continue;
    }
    for (const sentence of p.match(/[^.!?\n]+[.!?]*\s*|\n/g) ?? [p]) {
      const s = sentence.trim();
      if (!s) continue;
      if (bytes(s) <= max) units.push(s);
      else units.push(...hardSplit(s, max));
    }
  }
  // Junta unidades vizinhas enquanto couberem, para não mandar dezenas de balões.
  const out: string[] = [];
  let current = "";
  for (const unit of units) {
    const joined = current ? `${current}\n\n${unit}` : unit;
    if (current && bytes(joined) > max) {
      out.push(current);
      current = unit;
    } else current = joined;
  }
  if (current) out.push(current);
  return out;
}

export type InstagramSendResult =
  | { ok: true; messageId: string }
  | { ok: false; error: string; code?: "window" | "token" | "rate" | "other" };

/** Envia texto ao IGSID. Textos longos saem em várias mensagens; só é `ok` se todas saírem. */
export async function sendInstagramText(
  conn: { igUserId: string; accessToken: string },
  igsid: string,
  text: string,
): Promise<InstagramSendResult> {
  const chunks = splitInstagramText(text);
  if (!chunks.length) return { ok: false, error: "Mensagem vazia.", code: "other" };
  if (!/^\d{5,30}$/.test(igsid) || !/^\d{5,30}$/.test(conn.igUserId))
    return { ok: false, error: "Destinatário inválido.", code: "other" };
  let firstId = "";
  try {
    const version = appConfig().version;
    for (const chunk of chunks) {
      const body = obj(
        await request(`${GRAPH}/${version}/${conn.igUserId}/messages`, {
          method: "POST",
          headers: { ...bearer(conn.accessToken), "Content-Type": "application/json" },
          body: JSON.stringify({ recipient: { id: igsid }, message: { text: chunk } }),
        }),
      );
      firstId ||= str(body.message_id) ?? "";
    }
  } catch (error) {
    if (error instanceof InstagramGraphError)
      return { ok: false, error: error.message, code: error.code === "config" ? "other" : error.code };
    return { ok: false, error: MESSAGES.other, code: "other" };
  }
  return { ok: true, messageId: firstId };
}
