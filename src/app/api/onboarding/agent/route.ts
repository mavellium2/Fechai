import { NextResponse } from "next/server";
import { PermissionDeniedError, requirePermission } from "@/lib/session";
import { applyProfileToAgent, getAgentSummary } from "@/modules/onboarding-chat/apply";
import { chatOnboardingEnabled } from "@/modules/onboarding-chat/session";

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** A conta de quem está logado, ou a resposta de recusa. */
async function account(): Promise<{ tenantId: string } | NextResponse> {
  if (!chatOnboardingEnabled()) return fail("Indisponível.", 404);
  try {
    const { tenantId } = await requirePermission("conta:gerenciar");
    return { tenantId };
  } catch (error) {
    if (!(error instanceof PermissionDeniedError)) throw error;
    return fail(error.message, 403);
  }
}

/** Resumo de como o agente vai funcionar. */
export async function GET() {
  const auth = await account();
  if (auth instanceof NextResponse) return auth;
  const summary = await getAgentSummary(auth.tenantId);
  return summary ? NextResponse.json({ summary }) : fail("Conta não encontrada.", 404);
}

/** Cria (ou atualiza) o agente principal a partir da ficha. */
export async function POST() {
  const auth = await account();
  if (auth instanceof NextResponse) return auth;
  const applied = await applyProfileToAgent(auth.tenantId);
  return applied.ok ? NextResponse.json({ agentId: applied.agentId }) : fail(applied.error, 409);
}
