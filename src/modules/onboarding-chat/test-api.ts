/** A porta de entrada comum das rotas de /api/onboarding/test. */
import { NextResponse } from "next/server";
import type { OnboardingStatus } from "@prisma/client";
import { PermissionDeniedError } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { formatWait, rateLimit } from "@/lib/rate-limit";
import { chatOnboardingEnabled } from "./session";

const TESTABLE: OnboardingStatus[] = ["testando", "conectando", "conectado"];

export const testFail = (error: string, status = 400) => NextResponse.json({ error }, { status });

type Limit = { scope: string; max: number; windowSeconds: number };

/**
 * O teste não gasta a cota do plano (como o chat de teste do painel), então o
 * custo de IA é contido aqui, por conta.
 */
export const TEST_LIMITS = {
  open: [{ scope: "onboarding:test:open", max: 30, windowSeconds: 600 }],
  message: [
    { scope: "onboarding:test:msg", max: 20, windowSeconds: 60 },
    { scope: "onboarding:test:msg:dia", max: 200, windowSeconds: 86_400 },
  ],
  correction: [{ scope: "onboarding:test:fix", max: 30, windowSeconds: 600 }],
} satisfies Record<string, Limit[]>;

/** Devolve a conta liberada para o teste, ou a resposta de recusa pronta. */
export async function guardTest(
  permission: Promise<{ tenantId: string }>,
  limits: Limit[] = [],
): Promise<{ tenantId: string } | { response: NextResponse }> {
  let tenantId: string;
  try {
    ({ tenantId } = await permission);
  } catch (error) {
    if (!(error instanceof PermissionDeniedError)) throw error;
    return { response: testFail(error.message, 403) };
  }
  if (!chatOnboardingEnabled()) return { response: testFail("Indisponível.", 404) };

  const session = await prisma.onboardingSession.findUnique({ where: { tenantId }, select: { status: true } });
  if (!session) return { response: testFail("Conversa não encontrada.", 404) };
  // Depois de aprovar o teste, a conversa continua aberta até a ativação.
  if (!TESTABLE.includes(session.status)) return { response: testFail("O teste não está aberto. Recarregue a página.", 409) };

  for (const { scope, max, windowSeconds } of limits) {
    const limit = await rateLimit(scope, tenantId, max, windowSeconds);
    if (!limit.allowed) return { response: testFail(`Muitas tentativas. Espere ${formatWait(limit.retryAfterSeconds)}.`, 429) };
  }
  return { tenantId };
}
