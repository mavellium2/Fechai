import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { TEAM_ROLE_LABELS } from "@/lib/permissions";
import { INVITE_TTL_HOURS, resolveInvitation } from "@/modules/team/invitations";
import { AcceptInviteForm } from "../AcceptInviteForm";

export const metadata: Metadata = {
  title: "Aceitar convite",
  robots: { index: false, follow: false },
};

/**
 * Aceite do convite da equipe (SEG-06). Fora de `(guest)` pelo mesmo motivo de
 * `/redefinir-senha`: o link costuma ser aberto num navegador com outra sessão
 * de pé. O token vem no caminho para não vazar em `Referer` nem em log.
 */
export default async function AcceptInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invitation = await resolveInvitation(token);

  // Vencido, usado, cancelado ou inexistente: a mesma tela, sem dizer qual.
  if (!invitation) {
    return (
      <div>
        <h1 className="font-display text-2xl font-bold text-ink">Este convite não vale mais</h1>
        <p className="mt-1 text-sm leading-relaxed text-neutral">
          Convites valem por {INVITE_TTL_HOURS} horas e só funcionam uma vez. Se o seu venceu, foi cancelado ou já
          foi usado, peça um novo a quem convidou você.
        </p>
        <Alert tone="info" className="mt-6">
          Se você já criou a sua senha por este convite, é só entrar com o seu e-mail.
        </Alert>
        <p className="mt-6 text-center text-sm text-neutral">
          <Link href="/login" className="font-medium text-iris hover:underline">Ir para o login</Link>
        </p>
      </div>
    );
  }

  return (
    <AcceptInviteForm
      token={token}
      email={invitation.email}
      clinicName={invitation.tenantName}
      role={TEAM_ROLE_LABELS[invitation.teamRole]}
    />
  );
}
