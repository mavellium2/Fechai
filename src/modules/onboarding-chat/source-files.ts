/** Arquivo enviado: o tipo é decidido pelos primeiros bytes, não pelo nome nem pelo navegador. */
import type { LlmImage } from "@/modules/ai/types";
import { extractTextFromFile } from "@/modules/knowledge-base/extract";
import { SourceError } from "./source-error";
import { MAX_SOURCE_CHARS } from "./source-text";

export const MAX_SOURCE_FILE_BYTES = 10 * 1024 * 1024;

export type FileType = "application/pdf" | LlmImage["mimeType"];

export function detectFileType(data: Uint8Array): FileType | null {
  const starts = (text: string, offset = 0) => [...text].every((char, i) => data[offset + i] === char.charCodeAt(0));
  if (starts("%PDF-")) return "application/pdf";
  if (starts("\x89PNG\r\n\x1a\n")) return "image/png";
  if (starts("\xff\xd8\xff")) return "image/jpeg";
  if (starts("RIFF") && starts("WEBP", 8)) return "image/webp";
  return null;
}

export type SourceContent = { kind: "site" | "pdf"; text: string } | { kind: "imagem"; image: LlmImage };

export async function readSourceFile(data: Uint8Array<ArrayBuffer>): Promise<SourceContent> {
  if (data.length > MAX_SOURCE_FILE_BYTES) throw new SourceError("O arquivo passa de 10 MB. Mande uma versão menor.");
  const type = detectFileType(data);
  if (!type) throw new SourceError("Só consigo ler PDF ou foto (PNG, JPG ou WebP).");
  if (type !== "application/pdf") return { kind: "imagem", image: { mimeType: type, data: Buffer.from(data).toString("base64") } };

  let text: string;
  try {
    text = await extractTextFromFile(new File([data], "fonte.pdf", { type }));
  } catch {
    throw new SourceError("Não consegui ler esse PDF. Mande outra versão ou uma foto da página.");
  }
  // O pdf-parse separa as páginas com "-- 1 of 3 --", mesmo quando não há texto nenhum.
  if (text.replace(/-- \d+ of \d+ --/g, "").trim().length < 20) throw new SourceError("Esse PDF não tem texto, parece digitalizado. Mande uma foto da página.");
  return { kind: "pdf", text: text.slice(0, MAX_SOURCE_CHARS) };
}
