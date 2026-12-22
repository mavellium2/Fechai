import { NextResponse } from "next/server";
import { z } from "zod";
import { PermissionDeniedError, requirePermission } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { rateLimit } from "@/lib/rate-limit";
import { chatOnboardingEnabled } from "@/modules/onboarding-chat/session";
import { MAX_SOURCE_FILE_BYTES, tooBigMessage } from "@/modules/onboarding-chat/source-files";
import { MAX_SOURCES, processSource, type SourceInput } from "@/modules/onboarding-chat/source-service";

const schema = z.object({ url: z.string().trim().min(4).max(500) });
/** Folga para o envelope do multipart. */
const MAX_BODY = MAX_SOURCE_FILE_BYTES + 64 * 1024;

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** Link em JSON `{ url }` ou arquivo em multipart `file`. O arquivo é lido e descartado. */
async function readInput(req: Request): Promise<SourceInput | Response> {
  if (!req.headers.get("content-type")?.startsWith("multipart/form-data")) {
    const parsed = schema.safeParse(await req.json().catch(() => null));
    return parsed.success ? parsed.data : fail("Não recebi o link. Cole o endereço do site, por exemplo www.suaempresa.com.br.");
  }
  // Confere antes de ler: `formData()` carrega o corpo inteiro na memória.
  const length = Number(req.headers.get("content-length"));
  if (!length) return fail("O arquivo não chegou inteiro. Confira a internet e mande de novo.");
  if (length > MAX_BODY) return fail(tooBigMessage(length), 413);
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File) || !file.size) return fail("O arquivo chegou vazio. Confira se ele abre no seu computador e mande de novo.");
  if (file.size > MAX_SOURCE_FILE_BYTES) return fail(tooBigMessage(file.size), 413);
  return { fileName: file.name, data: new Uint8Array(await file.arrayBuffer()) };
}

/** Site, PDF ou foto da clínica: preenche os campos vazios da ficha como "a confirmar". */
export async function POST(req: Request) {
  if (!chatOnboardingEnabled()) return fail("Indisponível.", 404);

  let tenantId: string;
  try {
    ({ tenantId } = await requirePermission("conta:gerenciar"));
  } catch (error) {
    if (!(error instanceof PermissionDeniedError)) throw error;
    return fail(error.message, 403);
  }

  const session = await prisma.onboardingSession.findUnique({ where: { tenantId }, select: { id: true } });
  if (!session) return fail("A conversa de configuração ainda não começou. Atualize a página e mande de novo.", 404);
  if (!(await rateLimit("onboarding:fonte", tenantId, 10, 600)).allowed) {
    return fail("Você mandou 10 materiais em menos de 10 minutos, que é o limite. Espere alguns minutos e mande de novo.", 429);
  }
  if ((await prisma.onboardingSource.count({ where: { tenantId, sessionId: session.id } })) >= MAX_SOURCES) {
    return fail(`Você já mandou ${MAX_SOURCES} materiais, que é o máximo nesta configuração. Siga pela conversa ou corrija direto na ficha.`, 429);
  }

  const input = await readInput(req);
  if (input instanceof Response) return input;

  const result = await processSource(tenantId, session.id, input);
  return result.ok ? NextResponse.json({ message: result.message, profile: result.profile }) : fail(result.error, 422);
}
