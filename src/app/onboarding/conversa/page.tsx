import { notFound, redirect } from "next/navigation";
import { requireOwner } from "@/lib/session";
import { sessionCan } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { chatOnboardingEnabled, openSession } from "@/modules/onboarding-chat/session";
import { OnboardingChat } from "./OnboardingChat";

export const metadata = { title: "Conhecer o seu negócio" };

/** Onboarding conversacional: só a descoberta do cliente (docs/SDD/assistente-de-agente.md, "Primeiro agente"). */
export default async function OnboardingChatPage() {
  // A sessão vem antes da chave: lê o cookie e impede o build de congelar a
  // página como 404 com o valor que a variável tinha na compilação.
  const session = await requireOwner();
  if (!chatOnboardingEnabled()) notFound();
  if (!sessionCan(session.user, "conta:gerenciar")) redirect("/inicio");

  const tenant = await prisma.tenant.findUnique({
    where: { id: session.user.tenantId },
    select: { status: true },
  });
  if (!tenant) redirect("/login");
  if (tenant.status === "suspended") redirect("/inicio");

  const state = await openSession(session.user.tenantId, session.user.id);
  // Só a descoberta acontece aqui; teste, WhatsApp e ativação são do primeiro agente.
  if (state.status !== "coletando") redirect("/primeiro-agente");
  return <OnboardingChat {...state} />;
}
