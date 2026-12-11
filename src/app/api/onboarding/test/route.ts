import { NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/session";
import { guardTest, TEST_LIMITS, testFail } from "@/modules/onboarding-chat/test-api";
import { leaveTest, openTest, restartTest } from "@/modules/onboarding-chat/test-simulator";

const leaveSchema = z.object({ status: z.enum(["conectando", "coletando"]) });

/** Abre o teste: aplica a ficha atual no agente e traz a conversa. */
export async function POST() {
  const guard = await guardTest(requirePermission("conta:gerenciar"), TEST_LIMITS.open);
  if ("response" in guard) return guard.response;
  const opened = await openTest(guard.tenantId);
  return opened.ok ? NextResponse.json({ messages: opened.messages }) : testFail(opened.error, 422);
}

/** Aprova o agente (`conectando`) ou volta para ajustar a ficha (`coletando`). */
export async function PATCH(req: Request) {
  const guard = await guardTest(requirePermission("conta:gerenciar"));
  if ("response" in guard) return guard.response;
  const parsed = leaveSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return testFail("Pedido inválido.");
  const left = await leaveTest(guard.tenantId, parsed.data.status);
  return left.ok ? NextResponse.json({ status: parsed.data.status }) : testFail(left.error, 422);
}

/** Recomeça a conversa de teste; a anterior continua em Conversas, aba Testes. */
export async function DELETE() {
  const guard = await guardTest(requirePermission("conta:gerenciar"), TEST_LIMITS.open);
  if ("response" in guard) return guard.response;
  await restartTest(guard.tenantId);
  return NextResponse.json({ messages: [] });
}
