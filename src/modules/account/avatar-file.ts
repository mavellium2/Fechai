/** Regras do arquivo da foto de perfil. Puro: serve à action e aos testes. */
export const MAX_AVATAR_BYTES = 1024 * 1024;

export type AvatarMime = "image/jpeg" | "image/png" | "image/webp";

/** O tipo vem dos primeiros bytes, nunca do nome ou do `type` que o navegador manda. SVG fica de fora. */
export function sniffAvatar(bytes: Uint8Array): AvatarMime | null {
  const starts = (signature: number[], at = 0) => signature.every((byte, i) => bytes[at + i] === byte);
  if (starts([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return null;
}
