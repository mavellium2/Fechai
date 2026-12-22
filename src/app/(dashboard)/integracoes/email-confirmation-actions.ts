"use server";

import { requirePermission } from "@/lib/session";
import { formatWait, rateLimit } from "@/lib/rate-limit";
import { pendingEmailOwner, sendVerificationEmail } from "@/modules/auth/email-verification";

export type ResendState = { ok: boolean; message: string } | null;

export async function resendVerificationEmail(): Promise<ResendState> {
  const { tenantId } = await requirePermission("integracoes:gerenciar");
  const owner = await pendingEmailOwner(tenantId);
  if (!owner) return { ok: true, message: "E-mail já confirmado." };

  const limit = await rateLimit("verify-email", owner.id, 3, 15 * 60);
  if (!limit.allowed) return { ok: false, message: `Já enviamos várias vezes. Tente de novo em ${formatWait(limit.retryAfterSeconds)}.` };

  const sent = await sendVerificationEmail(owner);
  return sent.ok ? { ok: true, message: "Link enviado. Confira também o spam." } : { ok: false, message: sent.error };
}
