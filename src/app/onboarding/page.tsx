import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/session";
import { pendingEmailOwner } from "@/modules/auth/email-verification";
import { sessionCan } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { getAccountRoles, isAffiliateOnly } from "@/modules/affiliates/roles";
import { PLAN_BY_KEY } from "@/modules/billing/plans";
import { isStepNumber, parseDraft, FIRST_STEP } from "@/modules/tenants/onboarding-wizard";
import { ensureTenantWidgetDeployed } from "@/lib/widget/deploy";
import { summarizeWhatsappStatus } from "@/modules/whatsapp/instances";
import { chatOnboardingEnabled } from "@/modules/onboarding-chat/session";
import { OnboardingWizard } from "./OnboardingWizard";

/**
 * Onboarding guiado do usuário comum (OWNER). Uma rota, uma página: os 7
 * passos são estado do client component — não há navegação entre rotas.
 *
 * requireOwner() já manda o SUPERADMIN para o painel dele, então o wizard
 * nunca aparece para o usuário avançado.
 */
export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ modo?: string }> }) {
  const session = await requireOwner();
  // O wizard configura a conta: só quem pode (SEG-05). A equipe vai ao painel.
  if (!sessionCan(session.user, "conta:gerenciar")) redirect("/inicio");
  // Quem entrou só como afiliado não tem agente para configurar (o cadastro
  // manda todo mundo para cá; antes, /planos fazia esse desvio).
  if (isAffiliateOnly(await getAccountRoles(session.user.id))) redirect("/afiliado");

  const tenant = await prisma.tenant.findUnique({
    where: { id: session.user.tenantId },
    select: {
      name: true,
      planKey: true,
      status: true,
      onboardingCompleted: true,
      onboardingStep: true,
      onboardingDraft: true,
      whatsappInstances: { select: { status: true } },
    },
  });

  if (!tenant) redirect("/login");
  // Já passou por aqui: o wizard não volta a aparecer.
  if (tenant.onboardingCompleted) redirect("/inicio");
  // Conta suspensa não configura nada — o painel mostra o aviso e o suporte.
  if (tenant.status === "suspended") redirect("/inicio");
  // Com o chat ligado, ele é a porta de entrada de toda conta, de qualquer
  // segmento; `?modo=passos` é a saída que o próprio chat oferece.
  if (chatOnboardingEnabled() && (await searchParams).modo !== "passos") {
    redirect("/onboarding/conversa");
  }

  // Publica o widget.js do tenant na CDN sozinho — o snippet do passo Conectar já
  // funciona sem precisar visitar /whatsapp antes.
  await ensureTenantWidgetDeployed(session.user.tenantId);

  // Cérebro é a base real do agente, não um campo provisório do onboarding.
  // Assim, textos e arquivos adicionados aqui já aparecem no editor completo.
  const agent = await prisma.agent.findFirst({
    where: { tenantId: session.user.tenantId, archived: false },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    select: {
      id: true,
      knowledgeDocs: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          title: true,
          status: true,
          createdAt: true,
          fileUrl: true,
          fileName: true,
        },
      },
    },
  });
  if (!agent) redirect("/inicio");

  const unconfirmed = await pendingEmailOwner(session.user.tenantId);

  return (
    <OnboardingWizard
      unconfirmedEmail={unconfirmed?.email ?? null}
      businessName={tenant.name}
      tenantId={session.user.tenantId}
      planLabel={PLAN_BY_KEY[tenant.planKey].name}
      actionLimit={PLAN_BY_KEY[tenant.planKey].maxActiveActions}
      agentId={agent.id}
      knowledgeDocuments={agent.knowledgeDocs}
      whatsappStatus={summarizeWhatsappStatus(tenant.whatsappInstances)}
      initialStep={isStepNumber(tenant.onboardingStep) ? tenant.onboardingStep : FIRST_STEP}
      initialDraft={parseDraft(tenant.onboardingDraft)}
    />
  );
}
