import { NextResponse } from "next/server";
import { PermissionDeniedError, requirePermission } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { rateLimit } from "@/lib/rate-limit";
import { transcribeAudio } from "@/modules/ai/transcribe";
import { chatOnboardingEnabled } from "@/modules/onboarding-chat/session";
import { AUDIO_TYPES, MAX_AUDIO_BYTES } from "@/modules/onboarding-chat/composer";

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

// O áudio não entra no histórico. Só o texto revisto segue para o chat.
export async function POST(req: Request) {
  if (!chatOnboardingEnabled()) return fail("Indisponível.", 404);
  let tenantId: string;
  try {
    ({ tenantId } = await requirePermission("conta:gerenciar"));
  } catch (error) {
    if (!(error instanceof PermissionDeniedError)) throw error;
    return fail(error.message, 403);
  }
  const session = await prisma.onboardingSession.findFirst({
    where: { tenantId, status: { in: ["coletando", "testando"] },
      tenant: { status: "active", businessSegment: "odontologia", onboardingCompleted: false } },
    select: { id: true },
  });
  if (!session) return fail("A conversa de configuração não está aberta.", 409);
  const mime = req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  if (!AUDIO_TYPES.includes(mime)) return fail("Formato de áudio não aceito.", 415);
  if (!req.body) return fail("Áudio vazio.", 400);
  const tooLarge = () => fail("Escolha um áudio de até 8 MB.", 413);
  if (Number(req.headers.get("content-length")) > MAX_AUDIO_BYTES) return tooLarge();
  if (!(await rateLimit("onboarding:audio", tenantId, 10, 60)).allowed ||
      !(await rateLimit("onboarding:audio:dia", tenantId, 100, 86400)).allowed) {
    return fail("Limite de transcrições atingido. Tente mais tarde ou escreva sua resposta.", 429);
  }
  try {
    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_AUDIO_BYTES) {
        await reader.cancel();
        return tooLarge();
      }
      chunks.push(value);
    }
    if (!size) return fail("Áudio vazio.", 400);
    const text = (await transcribeAudio(Buffer.concat(chunks).toString("base64"), mime))?.trim();
    if (!text) return fail("Não consegui transcrever. Tente outro áudio ou digite sua resposta.", 422);
    if (text.length > 2000) return fail("A transcrição passou de 2.000 caracteres. Envie um áudio mais curto.", 400);
    return NextResponse.json({ text }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return fail("Não consegui ler o áudio. Tente novamente.", 503);
  }
}
