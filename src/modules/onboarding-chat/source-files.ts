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

const megabytes = (bytes: number) => (bytes / (1024 * 1024)).toLocaleString("pt-BR", { maximumFractionDigits: 1 });

export const tooBigMessage = (bytes: number) =>
  `O arquivo tem ${megabytes(bytes)} MB e o limite é 10 MB. Mande só as páginas com serviços, preços e horários, ou uma versão comprimida do PDF.`;

export const NOT_PDF_OR_PHOTO =
  "Esse arquivo não é PDF nem foto (PNG, JPG ou WebP), por isso não consigo ler. Se for Word, planilha ou apresentação, salve como PDF e mande de novo.";

/**
 * Por que o PDF não abriu, em palavras de quem não é técnico. O nome vem da
 * exceção do pdf.js, que o `extractTextFromFile` guarda em `cause`.
 */
export function unreadablePdfMessage(error: unknown): string {
  const name = error instanceof Error && error.cause instanceof Error ? error.cause.name : "";
  if (name === "PasswordException") {
    return "Esse PDF está protegido por senha, e eu não consigo abrir arquivo com senha. Salve uma cópia sem senha (no leitor de PDF, use Imprimir e depois Salvar como PDF) ou mande uma foto das páginas.";
  }
  if (name === "InvalidPDFException" || name === "FormatError") {
    return "Esse PDF está corrompido ou incompleto, por isso não abre. Isso costuma acontecer quando o download não terminou. Baixe ou exporte o arquivo de novo e mande outra vez, ou mande uma foto das páginas.";
  }
  return "Não consegui abrir esse PDF: o arquivo usa um formato que o leitor não reconhece. Tente exportar o PDF de novo pelo programa onde ele foi criado, ou mande uma foto das páginas.";
}

export const SCANNED_PDF =
  "Esse PDF é uma imagem escaneada, sem texto que eu consiga ler. Mande uma foto ou um print das páginas, que eu leio a imagem.";

export async function readSourceFile(data: Uint8Array<ArrayBuffer>): Promise<SourceContent> {
  if (data.length > MAX_SOURCE_FILE_BYTES) throw new SourceError(tooBigMessage(data.length));
  const type = detectFileType(data);
  if (!type) throw new SourceError(NOT_PDF_OR_PHOTO);
  if (type !== "application/pdf") return { kind: "imagem", image: { mimeType: type, data: Buffer.from(data).toString("base64") } };

  let text: string;
  try {
    text = await extractTextFromFile(new File([data], "fonte.pdf", { type }));
  } catch (error) {
    throw new SourceError(unreadablePdfMessage(error));
  }
  // O pdf-parse separa as páginas com "-- 1 of 3 --", mesmo quando não há texto nenhum.
  if (text.replace(/-- \d+ of \d+ --/g, "").trim().length < 20) throw new SourceError(SCANNED_PDF);
  return { kind: "pdf", text: text.slice(0, MAX_SOURCE_CHARS) };
}
