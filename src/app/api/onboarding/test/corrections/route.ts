import { NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/session";
import { guardTest, TEST_LIMITS, testFail } from "@/modules/onboarding-chat/test-api";
import { correctTestReply, MAX_CORRECTION } from "@/modules/onboarding-chat/test-simulator";

const schema = z.object({ messageId: z.string().min(1).max(100), correction: z.string().trim().min(2).max(MAX_CORRECTION) });

/** "O certo seria…": vira conhecimento do agente. */
export async function POST(req: Request) {
  const guard = await guardTest(requirePermission("conta:gerenciar"), TEST_LIMITS.correction);
  if ("response" in guard) return guard.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return testFail(`Escreva a resposta certa, com até ${MAX_CORRECTION} caracteres.`);
  const result = await correctTestReply(guard.tenantId, parsed.data.messageId, parsed.data.correction);
  return result.ok ? NextResponse.json(result) : testFail(result.error, 404);
}
