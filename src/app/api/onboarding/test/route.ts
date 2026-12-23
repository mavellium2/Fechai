import { NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/session";
import { guardTest, TEST_LIMITS, testFail } from "@/modules/onboarding-chat/test-api";
import { leaveTest, openTest, restartTest } from "@/modules/onboarding-chat/test-simulator";

const leaveSchema = z.object({ status: z.literal("conectando") });

/** Abre o teste e traz a conversa do agente que o assistente configura. */
export async function POST() {
  const guard = await guardTest(requirePermission("conta:gerenciar"), TEST_LIMITS.open);
  if ("response" in guard) return guard.response;
  const opened = await openTest(guard.tenantId);
  return opened.ok ? NextResponse.json({ messages: opened.messages }) : testFail(opened.error, 422);
}

/** Aprova o teste e segue para a conexão do WhatsApp (`conectando`). */
export async function PATCH(req: Request) {
  const guard = await guardTest(requirePermission("conta:gerenciar"));
  if ("response" in guard) return guard.response;
  const parsed = leaveSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return testFail("Pedido inválido.");
  const left = await leaveTest(guard.tenantId);
  return left.ok ? NextResponse.json({ status: parsed.data.status }) : testFail(left.error, 422);
}

/** Recomeça a conversa de teste; a anterior continua em Conversas, aba Testes. */
export async function DELETE() {
  const guard = await guardTest(requirePermission("conta:gerenciar"), TEST_LIMITS.open);
  if ("response" in guard) return guard.response;
  await restartTest(guard.tenantId);
  return NextResponse.json({ messages: [] });
}
