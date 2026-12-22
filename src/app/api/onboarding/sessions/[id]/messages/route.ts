import { logProtectedFailure } from "@/lib/protected-log";
import { NextResponse } from "next/server";
import { z } from "zod";
import { PermissionDeniedError, requirePermission } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { redis } from "@/lib/redis";
import { rateLimit } from "@/lib/rate-limit";
import { chatOnboardingEnabled } from "@/modules/onboarding-chat/session";
import { AI_DOWN, runOnboardingTurn, type TurnEvent } from "@/modules/onboarding-chat/turn";

const schema = z.object({ text: z.string().trim().min(1).max(2000) });

/**
 * Mensagem do cliente no onboarding. A resposta é um stream (SSE): a ficha sai a
 * cada campo gravado e a mensagem da IA no fim.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!chatOnboardingEnabled()) return NextResponse.json({ error: "Indisponível." }, { status: 404 });

  let tenantId: string;
  try {
    ({ tenantId } = await requirePermission("conta:gerenciar"));
  } catch (error) {
    if (!(error instanceof PermissionDeniedError)) throw error;
    return NextResponse.json({ error: error.message }, { status: 403 });
  }

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Escreva uma mensagem de até 2000 caracteres." }, { status: 400 });

  const { id } = await params;
  const session = await prisma.onboardingSession.findFirst({ where: { id, tenantId }, select: { id: true } });
  if (!session) return NextResponse.json({ error: "Conversa não encontrada." }, { status: 404 });

  const limit = await rateLimit("onboarding:msg", tenantId, 60, 60);
  if (!limit.allowed) return NextResponse.json({ error: "Muitas mensagens seguidas. Espere um instante." }, { status: 429 });

  // Um turno por vez: dois em paralelo responderiam sobre a ficha um do outro.
  const lock = `onboarding:turn:${session.id}`;
  const free = await redis.set(lock, "1", "EX", 120, "NX").catch(() => "OK");
  if (!free) return NextResponse.json({ error: "Ainda estou respondendo a anterior." }, { status: 409 });

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (event: TurnEvent) => {
        // Quem fechou a aba não derruba o turno: o resultado fica gravado.
        try { controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`)); } catch { /* conexão fechada */ }
      };
      try {
        await runOnboardingTurn({ tenantId, sessionId: session.id, text: parsed.data.text }, emit);
      } catch {
        logProtectedFailure("[onboarding] erro no turno");
        emit({ type: "error", message: AI_DOWN });
      } finally {
        await redis.del(lock).catch(() => {});
        try { controller.close(); } catch { /* já fechada */ }
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" },
  });
}
