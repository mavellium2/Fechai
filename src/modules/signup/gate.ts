import { prisma } from "@/lib/prisma";
import { systemScope } from "@/lib/tenant-scope";
import { isMailConfigured, sendMail } from "@/lib/mail";
import { appBaseUrl } from "@/lib/app-url";
import { buildInvitationEmail, emailHasLogin, normalizeEmail, renewInvitation } from "@/modules/team/invitations";

import { type SignupBlock } from "./blocks";

export { SIGNUP_BLOCK_MESSAGES, type SignupBlock } from "./blocks";

export async function signupBlock(rawEmail: string, jobFunction: string, now = new Date()): Promise<SignupBlock | null> {
  const email = normalizeEmail(rawEmail);
  // Contas antigas podem ter o e-mail com maiúsculas.
  if ((await emailHasLogin(email)) || (email !== rawEmail && (await emailHasLogin(rawEmail)))) return "has_account";

  const invitation = await systemScope("cadastro: convite em aberto para o e-mail", () =>
    prisma.invitation.findFirst({
      where: { email, acceptedAt: null, revokedAt: null, expiresAt: { gt: now }, tenant: { status: "active" } },
      orderBy: { createdAt: "desc" },
      select: { id: true, tenantId: true, invitedByLabel: true, tenant: { select: { name: true } } },
    }),
  );
  if (!invitation) return jobFunction === "recepcao" ? "needs_invite" : null;

  // Sem e-mail configurado o link atual não é trocado: quem convidou ainda pode mandá-lo.
  if (!isMailConfigured()) return "invited_no_mail";
  const renewed = await renewInvitation(invitation.tenantId, invitation.id, now);
  if (!renewed) return "invited_no_mail";
  const mail = buildInvitationEmail({
    clinicName: invitation.tenant.name,
    invitedBy: invitation.invitedByLabel ?? "A equipe",
    teamRole: renewed.teamRole,
    acceptUrl: `${await appBaseUrl()}/convite/${renewed.token}`,
  });
  const sent = await sendMail({ to: email, subject: mail.subject, html: mail.html, text: mail.text });
  return sent.ok ? "invited" : "invited_no_mail";
}
