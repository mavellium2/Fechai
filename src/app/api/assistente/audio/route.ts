import { NextResponse } from "next/server";
import { PermissionDeniedError, requirePermission } from "@/lib/session";
import { rateLimit } from "@/lib/rate-limit";
import { transcribeAudio } from "@/modules/ai/transcribe";
import { AUDIO_TYPES, MAX_AUDIO_BYTES } from "@/modules/onboarding-chat/composer";

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** Voz do chat do assistente: o áudio vira texto e não é guardado. */
export async function POST(req: Request) {
  let tenantId: string;
  try {
    ({ tenantId } = await requirePermission("agentes:configurar"));
  } catch (error) {
    if (!(error instanceof PermissionDeniedError)) throw error;
    return fail(error.message, 403);
  }
  const mime = req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  if (!AUDIO_TYPES.includes(mime)) return fail("Formato de áudio não aceito.", 415);
  if (!(await rateLimit("assistente:audio", tenantId, 10, 60)).allowed || !(await rateLimit("assistente:audio:dia", tenantId, 100, 86400)).allowed) {
    return fail("Limite de transcrições atingido. Tente mais tarde ou escreva.", 429);
  }
  const data = Buffer.from(await req.arrayBuffer());
  if (!data.length) return fail("Áudio vazio.", 400);
  if (data.length > MAX_AUDIO_BYTES) return fail("Escolha um áudio de até 8 MB.", 413);
  const text = (await transcribeAudio(data.toString("base64"), mime).catch(() => null))?.trim();
  if (!text) return fail("Não consegui transcrever. Tente de novo ou escreva.", 422);
  return NextResponse.json({ text: text.slice(0, 1500) }, { headers: { "Cache-Control": "no-store" } });
}
