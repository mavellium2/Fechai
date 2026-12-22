import { resolveSecret, type SafeCredential } from "./credentials";

/**
 * Saldo da conta na DeepSeek, lido com a mesma chave que responde os leads.
 *
 * Só a DeepSeek tem essa consulta entre os serviços em uso. O endereço é fixo no
 * código, e não montado a partir do que foi digitado no cadastro: a chave só
 * pode ir para o dono dela.
 *
 * A DeepSeek informa apenas o saldo do momento. Gasto por dia não existe na API.
 */
const BALANCE_URL = "https://api.deepseek.com/user/balance";
const TIMEOUT_MS = 5_000;

export type BalanceAmount = { currency: "USD" | "CNY"; total: number; granted: number; toppedUp: number };

export type AccountBalance =
  | { status: "ok"; canCall: boolean; amounts: BalanceAmount[] }
  | { status: "refused" }
  | { status: "unavailable" };

export function isDeepSeek(credential: Pick<SafeCredential, "provider" | "baseUrl">): boolean {
  if (credential.provider !== "custom" || !credential.baseUrl) return false;
  try {
    return new URL(credential.baseUrl).hostname === "api.deepseek.com";
  } catch {
    return false;
  }
}

/** Nunca lança: a tela de uso não pode cair porque um serviço externo falhou. */
export async function getDeepSeekBalance(credentialId: string): Promise<AccountBalance> {
  try {
    const secret = await resolveSecret("custom", credentialId);
    if (!secret) return { status: "refused" };
    const response = await fetch(BALANCE_URL, {
      headers: { Accept: "application/json", Authorization: `Bearer ${secret}` },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 401 || response.status === 403) return { status: "refused" };
    if (!response.ok) return { status: "unavailable" };
    return parseBalance(await response.json());
  } catch {
    return { status: "unavailable" };
  }
}

/** Os valores vêm como texto ("110.00"). Resposta fora do formato vira indisponível, nunca zero. */
export function parseBalance(body: unknown): AccountBalance {
  const { is_available: canCall, balance_infos: infos } = (body ?? {}) as Record<string, unknown>;
  if (typeof canCall !== "boolean" || !Array.isArray(infos)) return { status: "unavailable" };

  const amounts: BalanceAmount[] = [];
  for (const info of infos as Record<string, unknown>[]) {
    const currency = info?.currency;
    const [total, granted, toppedUp] = [info?.total_balance, info?.granted_balance, info?.topped_up_balance].map(toAmount);
    if ((currency !== "USD" && currency !== "CNY") || total === null) return { status: "unavailable" };
    amounts.push({ currency, total, granted: granted ?? 0, toppedUp: toppedUp ?? 0 });
  }
  return amounts.length > 0 ? { status: "ok", canCall, amounts } : { status: "unavailable" };
}

function toAmount(value: unknown): number | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : null;
}
