import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { recordAudit } from "@/modules/audit/log";
import { resolveUnitId } from "@/modules/units/units";
import { instagramAppConfig } from "./config";
import {
  exchangeCode,
  getOwnProfile,
  InstagramGraphError,
  longLivedToken,
  refreshToken,
  subscribeWebhooks,
} from "./graph";

const STATE_TTL_MS = 10 * 60 * 1000;
const REFRESH_WINDOW_MS = 10 * 24 * 3600 * 1000;
export const INSTAGRAM_SCOPES = "instagram_business_basic,instagram_business_manage_messages";

/** Código curto, seguro para ir na URL (`?erro=`). Nunca carrega mensagem da Meta. */
export type InstagramConnectionErrorCode =
  | "indisponivel"
  | "estado"
  | "autorizacao"
  | "outra_conta"
  | "webhook";

export class InstagramConnectionError extends Error {
  constructor(
    readonly code: InstagramConnectionErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "InstagramConnectionError";
  }
}

// ── estado assinado do OAuth ────────────────────────────────────────────────

export type InstagramState = { tenantId: string; userId: string; unitId: string | null };

function stateKey(appSecret: string): Buffer {
  return createHmac("sha256", appSecret).update("fechai:instagram:oauth-state:v1").digest();
}

export function signInstagramState(appSecret: string, data: InstagramState, now = Date.now()): string {
  const payload = Buffer.from(
    JSON.stringify({ t: data.tenantId, u: data.userId, n: data.unitId, e: now + STATE_TTL_MS, r: randomBytes(8).toString("hex") }),
  ).toString("base64url");
  const sig = createHmac("sha256", stateKey(appSecret)).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

/** Valida assinatura e validade. `null` para qualquer estado adulterado, expirado ou malformado. */
export function readInstagramState(appSecret: string, state: string, now = Date.now()): InstagramState | null {
  try {
    const [payload, sig, extra] = state.split(".");
    if (!payload || !sig || extra !== undefined) return null;
    const expected = createHmac("sha256", stateKey(appSecret)).update(payload).digest();
    const received = Buffer.from(sig, "base64url");
    if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;
    if (typeof data.e !== "number" || data.e < now) return null;
    if (typeof data.t !== "string" || typeof data.u !== "string") return null;
    return { tenantId: data.t, userId: data.u, unitId: typeof data.n === "string" ? data.n : null };
  } catch {
    return null;
  }
}

/** URL de autorização do Instagram para o painel redirecionar a pessoa. */
export function buildInstagramAuthUrl(input: { tenantId: string; userId: string; unitId?: string | null }): string {
  const config = instagramAppConfig();
  if (!config) throw new InstagramConnectionError("indisponivel", "A integração com o Instagram não está disponível nesta instalação.");
  // A unidade é resolvida (e validada contra a conta) na volta, em completeInstagramConnection.
  const unitId = input.unitId ?? null;
  const params = new URLSearchParams({
    client_id: config.appId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: INSTAGRAM_SCOPES,
    force_reauth: "true",
    state: signInstagramState(config.appSecret, { tenantId: input.tenantId, userId: input.userId, unitId }),
  });
  return `https://www.instagram.com/oauth/authorize?${params}`;
}

// ── conexão ────────────────────────────────────────────────────────────────

export async function completeInstagramConnection(input: {
  code: string;
  state: string;
}): Promise<{ unitId: string; igUserId: string; igUsername: string | null }> {
  const config = instagramAppConfig();
  if (!config) throw new InstagramConnectionError("indisponivel", "A integração com o Instagram não está disponível nesta instalação.");
  const state = readInstagramState(config.appSecret, input.state);
  if (!state) throw new InstagramConnectionError("estado", "A autorização expirou ou é inválida. Recomece a conexão.");
  const { tenantId } = state;
  const unitId = await resolveUnitId(tenantId, state.unitId);

  let token: string;
  let expiresInSeconds: number;
  let profile: { igUserId: string; username: string | null };
  try {
    const short = await exchangeCode(input.code, config.redirectUri);
    const long = await longLivedToken(short.accessToken);
    token = long.accessToken;
    expiresInSeconds = long.expiresInSeconds;
    profile = await getOwnProfile(token);
  } catch (error) {
    if (error instanceof InstagramGraphError && error.code === "config")
      throw new InstagramConnectionError("indisponivel", error.message);
    throw new InstagramConnectionError("autorizacao", "Não foi possível concluir a autorização do Instagram.");
  }

  // O igUserId é único entre todas as contas: a checagem cruza contas por natureza.
  const owner = await systemScope("instagram: dono do igUserId", () =>
    prisma.instagramConnection.findUnique({ where: { igUserId: profile.igUserId }, select: { tenantId: true, unitId: true } }),
  );
  if (owner && (owner.tenantId !== tenantId || owner.unitId !== unitId))
    throw new InstagramConnectionError(
      "outra_conta",
      owner.tenantId !== tenantId
        ? "Esta conta do Instagram já está conectada a outra conta do Fechai."
        : "Esta conta do Instagram já está conectada a outra unidade.",
    );

  const data = {
    status: "connected",
    igUserId: profile.igUserId,
    igUsername: profile.username,
    accessTokenEncrypted: encryptSecret(token),
    tokenExpiresAt: new Date(Date.now() + expiresInSeconds * 1000),
    lastError: null,
    lastErrorAt: null,
    connectedAt: new Date(),
  };
  const row = await prisma.instagramConnection.upsert({
    where: { tenantId_unitId: { tenantId, unitId } },
    create: { tenantId, unitId, ...data },
    update: data,
    select: { id: true },
  });

  try {
    await subscribeWebhooks(token, profile.igUserId);
  } catch {
    await prisma.instagramConnection.update({
      where: { id: row.id, tenantId },
      data: { status: "error", lastError: "Não foi possível assinar os eventos de mensagem.", lastErrorAt: new Date() },
    });
    throw new InstagramConnectionError("webhook", "A conta foi autorizada, mas não foi possível ativar o recebimento de mensagens.");
  }

  await recordAudit({
    event: "instagram.connected",
    tenantId,
    actor: { id: state.userId },
    target: { type: "InstagramConnection", id: row.id, label: profile.username ? `@${profile.username}` : profile.igUserId },
  });
  return { unitId, igUserId: profile.igUserId, igUsername: profile.username };
}

export async function disconnectInstagram(tenantId: string, unitId?: string | null): Promise<void> {
  const resolved = await resolveUnitId(tenantId, unitId);
  const row = await prisma.instagramConnection.findFirst({
    where: { tenantId, unitId: resolved },
    select: { id: true, igUsername: true, igUserId: true },
  });
  if (!row) return;
  await prisma.instagramConnection.update({
    where: { id: row.id, tenantId },
    data: { status: "disconnected", accessTokenEncrypted: null, tokenExpiresAt: null, lastError: null, lastErrorAt: null },
  });
  await recordAudit({
    event: "instagram.disconnected",
    tenantId,
    target: { type: "InstagramConnection", id: row.id, label: row.igUsername ? `@${row.igUsername}` : row.igUserId },
  });
}

export type InstagramStatus = {
  /** Há credenciais do app nesta instalação? Falso = "Indisponível nesta instalação". */
  available: boolean;
  connection: {
    id: string;
    unitId: string | null;
    status: string;
    igUserId: string;
    igUsername: string | null;
    agentReplies: boolean;
    tokenExpiresAt: Date | null;
    lastError: string | null;
    lastErrorAt: Date | null;
    connectedAt: Date | null;
  } | null;
};

/** Estado para a tela. Select explícito: o token (cifrado ou não) nunca sai daqui. */
export async function getInstagramStatus(tenantId: string, unitId?: string | null): Promise<InstagramStatus> {
  const resolved = await resolveUnitId(tenantId, unitId);
  const connection = await prisma.instagramConnection.findFirst({
    where: { tenantId, unitId: resolved },
    select: {
      id: true,
      unitId: true,
      status: true,
      igUserId: true,
      igUsername: true,
      agentReplies: true,
      tokenExpiresAt: true,
      lastError: true,
      lastErrorAt: true,
      connectedAt: true,
    },
  });
  return { available: instagramAppConfig() !== null, connection };
}

export async function setInstagramAgentReplies(tenantId: string, unitId: string | null | undefined, enabled: boolean): Promise<boolean> {
  const resolved = await resolveUnitId(tenantId, unitId);
  const { count } = await prisma.instagramConnection.updateMany({
    where: { tenantId, unitId: resolved },
    data: { agentReplies: enabled },
  });
  return count > 0;
}

/**
 * Renova os tokens que vencem em até 10 dias. Falha de token marca a conexão como
 * `error` para a tela pedir a reconexão. Chamada pelo worker; opera entre contas.
 */
export async function refreshExpiringTokens(now = new Date()): Promise<{ checked: number; refreshed: number; failed: number }> {
  const limit = new Date(now.getTime() + REFRESH_WINDOW_MS);
  const rows = await systemScope("instagram: renovação de tokens", () =>
    prisma.instagramConnection.findMany({
      where: { status: "connected", accessTokenEncrypted: { not: null }, tokenExpiresAt: { lte: limit } },
      select: { id: true, tenantId: true, accessTokenEncrypted: true },
    }),
  );
  let refreshed = 0;
  let failed = 0;
  for (const row of rows) {
    const token = row.accessTokenEncrypted ? decryptSecret(row.accessTokenEncrypted) : null;
    try {
      if (!token) throw new InstagramGraphError("token", "token ilegível");
      const next = await refreshToken(token);
      await prisma.instagramConnection.update({
        where: { id: row.id, tenantId: row.tenantId },
        data: {
          accessTokenEncrypted: encryptSecret(next.accessToken),
          tokenExpiresAt: new Date(now.getTime() + next.expiresInSeconds * 1000),
          lastError: null,
          lastErrorAt: null,
        },
      });
      refreshed++;
    } catch (error) {
      failed++;
      const isToken = !(error instanceof InstagramGraphError) || error.code === "token";
      // Falha passageira (rede, limite) tenta de novo na próxima rodada.
      if (isToken) {
        await prisma.instagramConnection.update({
          where: { id: row.id, tenantId: row.tenantId },
          data: { status: "error", lastError: "O acesso à conta do Instagram expirou. Reconecte a conta.", lastErrorAt: now },
        });
      }
    }
  }
  return { checked: rows.length, refreshed, failed };
}
