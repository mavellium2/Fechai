import { notFound, redirect } from "next/navigation";
import { requireOwner } from "@/lib/session";
import { sessionCan } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { chatOnboardingEnabled, openSession } from "@/modules/onboarding-chat/session";
import { OnboardingChat } from "./OnboardingChat";

export const metadata = { title: "Configurar o agente" };

/** Onboarding conversacional (docs/SDD/onboarding-conversacional.md, Fase 1). */
export default async function OnboardingChatPage() {
  // A sessão vem antes da chave: lê o cookie e impede o build de congelar a
  // página como 404 com o valor que a variável tinha na compilação.
  const session = await requireOwner();
  if (!chatOnboardingEnabled()) notFound();
  if (!sessionCan(session.user, "conta:gerenciar")) redirect("/inicio");

  const tenant = await prisma.tenant.findUnique({
    where: { id: session.user.tenantId },
    select: { status: true, businessSegment: true },
  });
  if (!tenant) redirect("/login");
  if (tenant.status === "suspended") redirect("/inicio");
  // Os outros nichos ainda não têm roteiro: seguem no passo a passo.
  if (tenant.businessSegment !== "odontologia") redirect("/onboarding");

  const state = await openSession(session.user.tenantId, session.user.id);
  return <OnboardingChat {...state} />;
}
