"use server";

import { rateLimit } from "@/lib/rate-limit";
import { requestContext } from "@/modules/auth/attempts";
import { confirmEmail } from "@/modules/auth/email-verification";

export type ConfirmEmailState = { done: boolean } | null;

/**
 * Pública: o token assinado é a credencial. É um botão, e não a abertura da
 * página, porque leitor de e-mail abre links sozinho.
 */
export async function confirmEmailAction(token: string): Promise<ConfirmEmailState> {
  const { ip } = await requestContext();
  if (!(await rateLimit("confirm-email:ip", ip, 20, 15 * 60)).allowed) return { done: false };
  return { done: await confirmEmail(String(token).slice(0, 1000)) };
}
