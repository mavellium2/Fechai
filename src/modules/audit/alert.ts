import { logProtectedFailure } from "@/lib/protected-log";

const MESSAGES = {
  write: "Falha ao gravar um evento de auditoria.",
  integrity: "A verificação da trilha de auditoria encontrou inconsistências.",
  unavailable: "Não foi possível conferir a integridade da auditoria.",
  permissions: "A credencial da aplicação diverge das permissões de auditoria esperadas.",
} as const;

type AlertKind = keyof typeof MESSAGES;
const nextAttempt = new Map<AlertKind, number>();

/** Não encaminha dados da operação, do banco ou da exceção para o canal externo. */
export async function notifyAuditFailure(kind: AlertKind): Promise<void> {
  const now = Date.now();
  if (now < (nextAttempt.get(kind) ?? 0)) return;
  nextAttempt.set(kind, now + 60_000);
  try {
    const url = new URL(process.env.AUDIT_ALERT_WEBHOOK_URL?.trim() ?? "");
    if (url.protocol !== "https:" || url.username || url.password || url.hash) throw new Error();
    const response = await fetch(url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(2_000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: `[Fechai] ${MESSAGES[kind]}` }),
    });
    await response.body?.cancel().catch(() => {});
    if (!response.ok) throw new Error();
    nextAttempt.set(kind, Date.now() + 5 * 60_000);
  } catch {
    logProtectedFailure("[audit] canal de alerta indisponível");
  }
}
