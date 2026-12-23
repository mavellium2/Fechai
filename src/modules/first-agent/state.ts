// Leituras do primeiro agente para o layout e a página. Escopo por conta em toda consulta.
import { cookies } from "next/headers";
import { hasPermission } from "@/lib/permissions";
import type { TeamRoleName } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { FIRST_AGENT_ENTER_PATH, FIRST_AGENT_SEEN_COOKIE, shouldRedirectToFirstAgent } from "./redirect";

/** Estado da sessão de onboarding, para decidir o redirecionamento do painel. */
export function readFirstAgentSession(tenantId: string) {
  return prisma.onboardingSession.findUnique({ where: { tenantId }, select: { status: true, completedAt: true } });
}

/** Conta e sessão que a página /primeiro-agente precisa; nulo se a conta não existe. */
export async function loadFirstAgentContext(tenantId: string) {
  const [tenant, session] = await Promise.all([
    prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { status: true, onboardingCompleted: true, businessSegment: true, profile: { select: { niche: true } } },
    }),
    prisma.onboardingSession.findUnique({ where: { tenantId }, select: { status: true } }),
  ]);
  if (!tenant) return null;
  return {
    suspended: tenant.status === "suspended",
    onboardingCompleted: tenant.onboardingCompleted,
    dental: (tenant.profile?.niche ?? tenant.businessSegment) === "odontologia",
    status: session?.status ?? null,
  };
}

/**
 * Para onde o layout do painel deve levar a conta agora (ou nulo): descoberta
 * concluída e primeiro agente nem ativado nem adiado. Lê o cookie; quem o grava
 * é a rota `entrar` (um layout não grava cookie), então /primeiro-agente, que
 * passa pelo mesmo layout, já o encontra e não volta para si mesma.
 */
export async function firstAgentRedirectTarget(
  tenantId: string,
  gate: { onboardingCompleted: boolean; teamRole: TeamRoleName | "NONE"; affiliateOnly: boolean },
): Promise<string | null> {
  const canManageAccount = hasPermission(gate.teamRole, "conta:gerenciar");
  if (!chatOnboardingOn() || !gate.onboardingCompleted || !canManageAccount || gate.affiliateOnly) return null;
  const [session, store] = await Promise.all([readFirstAgentSession(tenantId), cookies()]);
  const seen = store.has(FIRST_AGENT_SEEN_COOKIE);
  return shouldRedirectToFirstAgent({ onboardingCompleted: true, canManageAccount, affiliateOnly: false, session, seen }) ? FIRST_AGENT_ENTER_PATH : null;
}

/** Mesma chave de `onboarding-chat/session.ts`, repetida aqui para o módulo não depender dele (ciclo). */
function chatOnboardingOn(): boolean {
  return process.env.ONBOARDING_CHAT !== "0";
}
