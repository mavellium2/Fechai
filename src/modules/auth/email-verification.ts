import { appBaseUrl } from "@/lib/app-url";
import { isMailConfigured, sendMail, type SendMailResult } from "@/lib/mail";
import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { createVerificationToken, readVerificationToken, VERIFICATION_TTL_DAYS } from "./verification-token";

/**
 * Confirmação de e-mail. Não trava a entrada no painel: só é cobrada antes de
 * conectar um WhatsApp. Vale para contas criadas pelo /cadastro; as demais
 * nunca ficam pendentes.
 */
export const CONFIRM_EMAIL_MESSAGE = "Confirme seu e-mail antes de conectar o WhatsApp. Enviamos um link para a sua caixa de entrada.";

/** Quem ainda precisa confirmar nesta conta, ou `null` se nada impede. */
export async function pendingEmailOwner(tenantId: string) {
  // Em produção sem e-mail configurado o link nunca chegaria: não se cobra o
  // que a pessoa não tem como cumprir.
  if (process.env.NODE_ENV === "production" && !isMailConfigured()) return null;
  return prisma.user.findFirst({
    where: { tenantId, teamRole: "OWNER", emailVerificationPending: true },
    select: { id: true, email: true, name: true },
  });
}

/** Mensagem que barra a conexão. Personificação (suporte) não é barrada. */
export async function whatsappEmailBlock(context: { tenantId: string; member: { impersonating: boolean } }): Promise<string | null> {
  if (context.member.impersonating) return null;
  return (await pendingEmailOwner(context.tenantId)) ? CONFIRM_EMAIL_MESSAGE : null;
}

export async function sendVerificationEmail(user: { id: string; email: string; name: string | null }): Promise<SendMailResult> {
  const url = `${await appBaseUrl()}/confirmar-email/${createVerificationToken(user.id, user.email)}`;
  const hello = user.name ? `Olá, ${user.name}.` : "Olá.";
  const safeHello = hello.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  return sendMail({
    to: user.email,
    subject: "Confirme seu e-mail no fechai",
    text: `${hello}\n\nConfirme seu e-mail para conectar o WhatsApp ao fechai:\n${url}\n\nO link vale por ${VERIFICATION_TTL_DAYS} dias. Se você não criou a conta, ignore esta mensagem.`,
    html: `<p>${safeHello}</p><p>Confirme seu e-mail para conectar o WhatsApp ao fechai.</p><p><a href="${url}">Confirmar meu e-mail</a></p><p>O link vale por ${VERIFICATION_TTL_DAYS} dias. Se você não criou a conta, ignore esta mensagem.</p>`,
  });
}

/** `false` = link inválido ou vencido. Confirmar de novo não é erro. */
export async function confirmEmail(token: string): Promise<boolean> {
  const data = readVerificationToken(token);
  if (!data) return false;
  // Sem sessão: a conta sai do próprio token assinado.
  return systemScope("confirmação de e-mail: usuário do token", async () => {
    const user = await prisma.user.findFirst({ where: { id: data.userId, email: data.email }, select: { id: true } });
    if (!user) return false;
    await prisma.user.updateMany({
      where: { id: data.userId, emailVerificationPending: true },
      data: { emailVerificationPending: false, emailVerifiedAt: new Date() },
    });
    return true;
  });
}
