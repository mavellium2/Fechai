import type { TeamRole, UserRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logProtectedFailure } from "@/lib/protected-log";
import { redis } from "@/lib/redis";
import { systemScope } from "@/lib/tenant-scope";

/**
 * Sessões revogáveis (SEG-04, ADR-006).
 *
 * O JWT leva `sessionVersion`. A cada renovação da sessão o callback `jwt`
 * (`src/auth.ts`) confere o estado do usuário no banco, com cache curto no
 * Redis. Se o usuário foi desativado, mudou de conta ou a versão subiu (troca
 * de senha, "sair de todos os dispositivos", desativação, troca de papel), a
 * sessão cai. Subir a versão apaga o cache, então o efeito vale já na próxima
 * requisição; sem Redis, a leitura vai direto ao banco.
 */

export type SessionState = {
  active: boolean;
  sessionVersion: number;
  teamRole: TeamRole;
  extraPermissions?: string[];
  role: UserRole;
  tenantId: string;
  totpEnabled: boolean;
  requireTotp: boolean;
};

/** O que o token carrega para ser conferido. */
export type SessionTokenFacts = {
  tenantId?: string;
  sessionVersion?: number;
  totpVerified?: boolean;
  /** Instante do login, em ms. */
  loginAt?: number;
};

/** Duração máxima de uma sessão, mesmo em uso contínuo. */
export const SESSION_ABSOLUTE_MS = 7 * 24 * 60 * 60 * 1000;
/** Sem uso por este tempo, a sessão expira (é o `maxAge` do Auth.js). */
export const SESSION_IDLE_SECONDS = 12 * 60 * 60;
/** De quanto em quanto tempo o Auth.js renova o cookie da sessão. */
export const SESSION_UPDATE_SECONDS = 15 * 60;
/** Cache do estado no Redis. */
export const SESSION_STATE_TTL_SECONDS = 60;
/** "Último acesso" é gravado no máximo uma vez neste intervalo. */
export const LAST_SEEN_EVERY_MS = 60 * 60 * 1000;

export type SessionProblem = "missing" | "inactive" | "version" | "tenant" | "expired" | "totp";

/**
 * Regra pura: por que este token não vale mais, ou `null` se vale. Token antigo
 * (de antes desta regra) não tem `sessionVersion` nem `loginAt`: vale como
 * versão 0 e login agora, para ninguém ser derrubado no deploy.
 */
export function sessionProblem(token: SessionTokenFacts, state: SessionState | null, now = Date.now()): SessionProblem | null {
  if (!state) return "missing";
  if (!state.active) return "inactive";
  if ((token.sessionVersion ?? 0) !== state.sessionVersion) return "version";
  if (token.tenantId && token.tenantId !== state.tenantId) return "tenant";
  if (typeof token.loginAt === "number" && now - token.loginAt > SESSION_ABSOLUTE_MS) return "expired";
  if ((state.role === "SUPERADMIN" || state.requireTotp || state.totpEnabled)
    && (!state.totpEnabled || token.totpVerified !== true)) return "totp";
  return null;
}

const cacheKey = (userId: string) => `session-state:${userId}`;

/** Redis lento ou fora do ar não pode segurar a requisição: desiste e usa o banco. */
const REDIS_TIMEOUT_MS = 300;

async function withRedis<T>(operation: () => Promise<T>): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const call = operation();
    call.catch(() => {});
    const timeout = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), REDIS_TIMEOUT_MS);
    });
    return await Promise.race([call, timeout]);
  } catch {
    return undefined;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function parseCached(raw: string | null): SessionState | null | undefined {
  if (raw === null) return undefined;
  try {
    const value = JSON.parse(raw) as SessionState | { missing: true };
    if ("missing" in value) return null;
    return typeof value.totpEnabled === "boolean" && typeof value.requireTotp === "boolean" ? value : undefined;
  } catch {
    return undefined;
  }
}

/** Estado do usuário para conferir a sessão. `null` = o usuário não existe mais. */
export async function readSessionState(userId: string): Promise<SessionState | null> {
  // Redis fora do ar: confere direto no banco.
  const cached = parseCached((await withRedis(() => redis.get(cacheKey(userId)))) ?? null);
  if (cached !== undefined) return cached;
  // O id vem do token assinado: é o próprio usuário da sessão.
  const user = await systemScope("sessão: estado do usuário do token", () =>
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        active: true, sessionVersion: true, teamRole: true, extraPermissions: true, role: true, tenantId: true,
        totpSecretCiphertext: true, tenant: { select: { requireTotp: true } },
      },
    }),
  );
  let state: SessionState | null = null;
  if (user) {
    const { tenant, totpSecretCiphertext, ...claims } = user;
    state = { ...claims, totpEnabled: Boolean(totpSecretCiphertext), requireTotp: tenant.requireTotp };
  }
  await withRedis(() => redis.set(cacheKey(userId), JSON.stringify(state ?? { missing: true }), "EX", SESSION_STATE_TTL_SECONDS));
  return state;
}

/** Esquece o estado guardado: a próxima requisição relê o banco. */
export async function forgetSessionState(userId: string): Promise<void> {
  // Se o Redis não responder, o cache expira sozinho em SESSION_STATE_TTL_SECONDS.
  await withRedis(() => redis.del(cacheKey(userId)));
}

/**
 * Derruba todas as sessões abertas do usuário (inclusive a de quem chama).
 * Usado ao trocar ou redefinir a senha, desativar, mudar o papel e em "sair de
 * todos os dispositivos". A conta vai no filtro: só derruba usuário da conta.
 */
export async function revokeSessions(tenantId: string, userId: string): Promise<boolean> {
  const updated = await prisma.user.updateMany({
    where: { id: userId, tenantId },
    data: { sessionVersion: { increment: 1 } },
  });
  await forgetSessionState(userId);
  return updated.count === 1;
}

type RenewableToken = SessionTokenFacts & {
  sub?: string;
  role?: string;
  teamRole?: string;
  extraPermissions?: string[];
  seenAt?: number;
};

/**
 * O que o callback `jwt` faz a cada renovação: confere o estado e devolve o
 * token atualizado (papel novo vale sem sair e entrar), ou `null` para apagar a
 * sessão. Separado do `auth.ts` para ser testado sem o Auth.js.
 */
export async function renewSessionToken<T extends RenewableToken>(token: T, now = Date.now()): Promise<T | null> {
  if (!token.sub) return null;
  const state = await readSessionState(token.sub);
  if (!state || sessionProblem(token, state, now)) return null;
  token.role = state.role;
  token.teamRole = state.teamRole;
  token.extraPermissions = state.extraPermissions;
  token.tenantId = state.tenantId;
  if (!token.seenAt || now - token.seenAt > LAST_SEEN_EVERY_MS) {
    token.seenAt = now;
    void touchLastSeen(state.tenantId, token.sub, new Date(now));
  }
  return token;
}

/** Marca o último acesso, sem nunca derrubar a requisição. */
export async function touchLastSeen(tenantId: string, userId: string, now = new Date()): Promise<void> {
  try {
    await prisma.user.updateMany({ where: { id: userId, tenantId }, data: { lastSeenAt: now } });
  } catch {
    logProtectedFailure("[auth] não foi possível registrar o último acesso");
  }
}
