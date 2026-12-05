/** Regras dos arquivos do cliente. Puro: serve à action, à tela e aos testes. */
export const MAX_MEDIA_BYTES = 10 * 1024 * 1024;
export const MAX_MEDIA_PER_CLIENT = 100;

export const MEDIA_KINDS = [
  { value: "logo", label: "Logo", plural: "Logos" },
  { value: "identidade", label: "Identidade visual", plural: "Identidade visual" },
  { value: "foto", label: "Foto da clínica", plural: "Fotos da clínica" },
  { value: "outro", label: "Outro arquivo", plural: "Outros arquivos" },
] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number]["value"];
export const isMediaKind = (value: unknown): value is MediaKind => MEDIA_KINDS.some((item) => item.value === value);

export const MEDIA_ACCEPT = "image/jpeg,image/png,image/webp,application/pdf";

/** O tipo vem dos primeiros bytes. SVG fica de fora: pode carregar script. */
export function sniffMedia(bytes: Uint8Array) {
  const starts = (signature: number[], at = 0) => signature.every((byte, i) => bytes[at + i] === byte);
  if (starts([0xff, 0xd8, 0xff])) return { mime: "image/jpeg", extension: "jpg" };
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mime: "image/png", extension: "png" };
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return { mime: "image/webp", extension: "webp" };
  if (starts([0x25, 0x50, 0x44, 0x46, 0x2d])) return { mime: "application/pdf", extension: "pdf" };
  return null;
}

export const sizeLabel = (bytes: number) => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
