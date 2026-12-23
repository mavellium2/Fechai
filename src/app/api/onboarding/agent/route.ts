import { NextResponse } from "next/server";
import { PermissionDeniedError, requirePermission } from "@/lib/session";
import { completeDiscovery } from "@/modules/onboarding-chat/finish";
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

/** Conclui a descoberta: o cliente segue para criar o primeiro agente. Não grava no agente. */
export async function POST() {
  const auth = await account();
  if (auth instanceof NextResponse) return auth;
  const done = await completeDiscovery(auth.tenantId);
  return done.ok ? NextResponse.json({ ok: true }) : fail(done.error, 409);
}
