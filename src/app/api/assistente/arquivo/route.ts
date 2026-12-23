import { NextResponse } from "next/server";
import { PermissionDeniedError, requirePermission } from "@/lib/session";
import { rateLimit } from "@/lib/rate-limit";
import { MAX_SOURCE_FILE_BYTES, readSourceFile, tooBigMessage } from "@/modules/onboarding-chat/source-files";
import { SourceError } from "@/modules/onboarding-chat/source-error";
import { MAX_ATTACHMENT_CHARS } from "@/modules/agent-assistant/chat/attachment";

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
const PLAIN = /\.(txt|md|csv)$/i;

/** Arquivo do chat do assistente: devolve só o texto, que o cliente confere antes de enviar. O arquivo é descartado. */
export async function POST(req: Request) {
  let tenantId: string;
  try {
    ({ tenantId } = await requirePermission("agentes:configurar"));
  } catch (error) {
    if (!(error instanceof PermissionDeniedError)) throw error;
    return fail(error.message, 403);
  }
  if (!(await rateLimit("assistente:arquivo", tenantId, 10, 600)).allowed) return fail("Muitos arquivos em pouco tempo. Espere alguns minutos.", 429);
  const length = Number(req.headers.get("content-length"));
  if (!length) return fail("O arquivo não chegou inteiro. Mande de novo.");
  if (length > MAX_SOURCE_FILE_BYTES + 64 * 1024) return fail(tooBigMessage(length), 413);
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File) || !file.size) return fail("O arquivo chegou vazio.");
  if (file.size > MAX_SOURCE_FILE_BYTES) return fail(tooBigMessage(file.size), 413);

  let text: string;
  if (PLAIN.test(file.name)) {
    text = new TextDecoder().decode(await file.arrayBuffer());
  } else {
    try {
      const content = await readSourceFile(new Uint8Array(await file.arrayBuffer()));
      if (content.kind !== "pdf") return fail("Por enquanto leio PDF e arquivos de texto (.txt, .md, .csv). Para foto ou print, escreva o que aparece nela.", 415);
      text = content.text;
    } catch (error) {
      return fail(error instanceof SourceError ? error.message : "Não consegui ler esse arquivo.", 422);
    }
  }
  text = text.replace(/\u0000/g, "").trim();
  if (!text) return fail("Não achei texto nesse arquivo.", 422);
  return NextResponse.json({ name: file.name.slice(0, 80), text: text.slice(0, MAX_ATTACHMENT_CHARS), cut: text.length > MAX_ATTACHMENT_CHARS });
}
