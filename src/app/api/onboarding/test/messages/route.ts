import { logProtectedFailure } from "@/lib/protected-log";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/session";
import { guardTest, TEST_LIMITS, testFail } from "@/modules/onboarding-chat/test-api";
import { sendTestMessage } from "@/modules/onboarding-chat/test-simulator";

const schema = z.object({ text: z.string().trim().min(1).max(2000) });

/** Mensagem do "paciente" no teste. Nunca sai pelo WhatsApp. */
export async function POST(req: Request) {
  const guard = await guardTest(requirePermission("conta:gerenciar"), TEST_LIMITS.message);
  if ("response" in guard) return guard.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return testFail("Escreva uma mensagem de até 2000 caracteres.");

  try {
    const turn = await sendTestMessage(guard.tenantId, parsed.data.text);
    return turn.ok ? NextResponse.json({ messages: turn.messages, handedOff: turn.handedOff }) : testFail(turn.error, 503);
  } catch {
    logProtectedFailure("[onboarding] teste do agente falhou");
    return testFail("Não foi possível falar com o agente agora. Tente de novo.", 503);
  }
}
