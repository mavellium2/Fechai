import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { missingDiscoveryFields } from "@/modules/agent-profile/fields";
import { getProfile } from "@/modules/agent-profile/service";

export type FinishResult = { ok: true } | { ok: false; error: string };

const ALREADY_DONE = "Esta etapa já foi concluída. Recarregue a página.";

/**
 * Fim do onboarding: a descoberta está completa e confirmada. Conclui o
 * onboarding da conta e leva a conversa para o primeiro agente (`testando`).
 * Não grava nada no agente, e `completedAt` só vem quando ele for ativado.
 */
export async function completeDiscovery(tenantId: string): Promise<FinishResult> {
  const [profile, session] = await Promise.all([
    getProfile(tenantId),
    prisma.onboardingSession.findUnique({ where: { tenantId }, select: { status: true } }),
  ]);
  if (!session) return { ok: false, error: "Conversa não encontrada." };
  if (session.status !== "coletando") return { ok: false, error: ALREADY_DONE };

  const missing = missingDiscoveryFields(profile.values, profile.unconfirmed, profile.niche).map((field) => field.label);
  if (missing.length) return { ok: false, error: `Falta preencher ou confirmar: ${missing.join(", ")}.` };

  return prisma.$transaction(async (tx: Prisma.TransactionClient): Promise<FinishResult> => {
    // Condicionado ao estado: com duas abas, só a primeira conclui.
    const closed = await tx.tenant.updateMany({ where: { id: tenantId, onboardingCompleted: false }, data: { onboardingCompleted: true } });
    if (!closed.count) return { ok: false, error: ALREADY_DONE };
    await tx.onboardingSession.updateMany({ where: { tenantId, status: "coletando" }, data: { status: "testando" } });
    return { ok: true };
  });
}
