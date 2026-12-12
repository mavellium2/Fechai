import { prisma } from "@/lib/prisma";
import { decryptSecret, encryptSecret, ENCRYPTED_SECRET_PREFIX, isEncryptionConfigured } from "@/lib/crypto";
import { logProtectedFailure } from "@/lib/protected-log";
import type { CalendarIntegration } from "@prisma/client";
import { getCalendarFeatures } from "./features";

/**
 * Integração opcional com o Google Agenda.
 *
 * OAuth na mão (fetch nos endpoints do Google) em vez da SDK `googleapis`: são
 * três chamadas HTTP e a SDK traz ~50MB de dependências para o build do Next.
 *
 * A integração é POR CONTA (tenant), não da plataforma: as credenciais no env
 * (`GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`) identificam o fechai como app; o
 * token de cada cliente vem do consentimento dele e fica em
 * `CalendarIntegration`.
 */

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const CALENDAR_API = "https://www.googleapis.com/calendar/v3";
const USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo";

/** `calendar.events` basta: criar/editar eventos, sem ler a agenda inteira. */
const SCOPES = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/userinfo.email",
].join(" ");

export function isGoogleCalendarConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && isEncryptionConfigured());
}

/**
 * URI de retorno registrada no Console do Google. Derivada da URL pública do
 * app para não virar mais uma variável para o cliente errar — `GOOGLE_REDIRECT_URI`
 * continua aceito para ambientes onde a URL do OAuth difere da NEXTAUTH_URL.
 */
export function googleRedirectUri(): string {
  if (process.env.GOOGLE_REDIRECT_URI) return process.env.GOOGLE_REDIRECT_URI;
  const base = (process.env.NEXTAUTH_URL ?? "http://localhost:3001").replace(/\/$/, "");
  return `${base}/api/integrations/google/callback`;
}

/** URL do consentimento. `state` volta no callback — usamos para o tenantId. */
export function googleAuthUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: SCOPES,
    // `offline` + `consent`: sem os dois o Google só manda refresh_token na
    // PRIMEIRA autorização da conta — reconectar depois viria sem ele e a
    // integração morreria em uma hora.
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return `${AUTH_URL}?${params}`;
}

type TokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
};

async function postToken(body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      ...body,
    }),
  });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    throw new Error(`Google OAuth ${res.status}`);
  }
  return res.json();
}

/** Troca o `code` do callback pelos tokens e grava a integração do tenant. */
export async function connectGoogleCalendar(tenantId: string, code: string) {
  if (!isEncryptionConfigured()) throw new Error("O Google Agenda exige a chave de criptografia do Fechai.");
  const token = await postToken({
    code,
    redirect_uri: googleRedirectUri(),
    grant_type: "authorization_code",
  });

  let accountEmail: string | null = null;
  try {
    const res = await fetch(USERINFO_URL, {
      headers: { Authorization: `Bearer ${token.access_token}` },
    });
    if (res.ok) accountEmail = ((await res.json()) as { email?: string }).email ?? null;
  } catch {
    // O e-mail é só rótulo na tela — não vale falhar a conexão por causa dele.
  }

  const expiresAt = new Date(Date.now() + token.expires_in * 1000);
  const data = {
    provider: "google",
    accountEmail,
    accessToken: encryptSecret(token.access_token),
    expiresAt,
    ...(token.refresh_token ? { refreshToken: encryptSecret(token.refresh_token) } : {}),
  };

  await prisma.calendarIntegration.upsert({
    where: { tenantId },
    create: { tenantId, calendarId: "primary", syncEnabled: true, ...data },
    // Reconexão sem refresh_token novo mantém o antigo (spread condicional acima).
    update: data,
  });
}

export async function disconnectGoogleCalendar(tenantId: string) {
  await prisma.calendarIntegration.deleteMany({ where: { tenantId } });
}

export async function getCalendarIntegration(tenantId: string) {
  return prisma.calendarIntegration.findUnique({
    where: { tenantId },
    select: { accountEmail: true, syncEnabled: true },
  });
}

function readGoogleToken(value: string): string | null {
  // Integrações antigas continuam funcionando até a migração. Um envelope
  // inválido não pode ser enviado ao Google como se fosse um token em claro.
  return value.startsWith(ENCRYPTED_SECRET_PREFIX) ? decryptSecret(value) : value;
}

/** Access token válido, renovando pelo refresh quando faltar menos de 1 min. */
async function validAccessToken(integration: CalendarIntegration): Promise<string | null> {
  const { id, tenantId, accessToken, refreshToken, expiresAt } = integration;
  if (expiresAt.getTime() - Date.now() > 60_000) {
    const usableToken = readGoogleToken(accessToken);
    if (usableToken) return usableToken;
  }
  const refresh = refreshToken && readGoogleToken(refreshToken);
  if (!refresh || !isEncryptionConfigured()) return null;

  try {
    const token = await postToken({
      refresh_token: refresh,
      grant_type: "refresh_token",
    });
    // Uma reconexão, desconexão ou migração durante o fetch não pode ser
    // sobrescrita por uma renovação feita com as credenciais anteriores.
    const { count } = await prisma.calendarIntegration.updateMany({
      where: { id, tenantId, accessToken, refreshToken },
      data: {
        accessToken: encryptSecret(token.access_token),
        refreshToken: encryptSecret(token.refresh_token || refresh),
        expiresAt: new Date(Date.now() + token.expires_in * 1000),
      },
    });
    return count === 1 ? token.access_token : null;
  } catch {
    logProtectedFailure("[google-calendar] falha ao renovar token");
    return null;
  }
}

export type GoogleEventInput = {
  title: string;
  description?: string;
  startsAt: Date;
  endsAt: Date;
  timeZone: string;
};

/**
 * Espelha o compromisso no Google. Retorna o id do evento, ou null quando a
 * conta não está conectada / a sincronização falhou.
 *
 * Nunca lança: a agenda do fechai é a fonte da verdade e o horário já foi
 * combinado com o lead — uma indisponibilidade do Google não pode derrubar o
 * atendimento nem desfazer o agendamento.
 */
export async function pushEventToGoogle(
  tenantId: string,
  input: GoogleEventInput,
): Promise<string | null> {
  try {
    const integration = await prisma.calendarIntegration.findUnique({ where: { tenantId } });
    if (!integration || !integration.syncEnabled) return null;
    // Desabilitar em /integracoes precisa PARAR o espelho, não só esconder o
    // card da agenda.
    if (!(await getCalendarFeatures(tenantId)).googleEnabled) return null;

    const accessToken = await validAccessToken(integration);
    if (!accessToken) return null;

    const res = await fetch(
      `${CALENDAR_API}/calendars/${encodeURIComponent(integration.calendarId)}/events`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          summary: input.title,
          description: input.description,
          start: { dateTime: input.startsAt.toISOString(), timeZone: input.timeZone },
          end: { dateTime: input.endsAt.toISOString(), timeZone: input.timeZone },
        }),
      },
    );

    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      logProtectedFailure("[google-calendar] criar evento falhou", res.status);
      return null;
    }
    return ((await res.json()) as { id?: string }).id ?? null;
  } catch {
    logProtectedFailure("[google-calendar] criar evento falhou");
    return null;
  }
}

/** Remove o evento espelhado. Silencioso pelo mesmo motivo do push. */
export async function deleteEventFromGoogle(
  tenantId: string, eventId: string,
  expected?: Pick<CalendarIntegration, "id" | "calendarId" | "accountEmail">,
): Promise<boolean> {
  try {
    const integration = await prisma.calendarIntegration.findUnique({ where: { tenantId } });
    if (!integration) return false;
    if (expected && (integration.id !== expected.id || integration.calendarId !== expected.calendarId
      || !expected.accountEmail || integration.accountEmail !== expected.accountEmail)) return false;
    const accessToken = await validAccessToken(integration);
    if (!accessToken) return false;

    const response = await fetch(
      `${CALENDAR_API}/calendars/${encodeURIComponent(integration.calendarId)}/events/${encodeURIComponent(eventId)}`,
      { method: "DELETE", headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(15_000) },
    );
    await response.body?.cancel().catch(() => {});
    return response.ok || Boolean(expected && response.status === 410);
  } catch {
    logProtectedFailure("[google-calendar] remover evento falhou");
    return false;
  }
}
