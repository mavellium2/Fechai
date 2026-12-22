/**
 * Canal do contato, sem banco. O `Lead.phone` nem sempre é um telefone:
 * `web:` (widget), `sandbox:` (teste) e `ig:` (Instagram Direct) são
 * identificadores sintéticos. Qualquer seleção para envio por WhatsApp usa
 * `WHATSAPP_REACHABLE_PHONE` no `where`; qualquer envio avulso confere
 * `canSendWhatsApp`.
 */
import { isInstagramPhone, INSTAGRAM_PHONE_PREFIX } from "@/modules/instagram/identity";

/** Filtro Prisma para `Lead.phone`: tira o contato do Instagram da seleção. */
export const NOT_INSTAGRAM_PHONE = { not: { startsWith: INSTAGRAM_PHONE_PREFIX } } as const;

/** Verdadeiro quando o `phone` pode, em tese, ser um número de WhatsApp. */
export function canSendWhatsApp(phone: string | null | undefined): boolean {
  if (!phone) return false;
  if (isInstagramPhone(phone) || phone.startsWith(INSTAGRAM_PHONE_PREFIX)) return false;
  return !phone.startsWith("web:") && !phone.startsWith("sandbox:");
}

/** Rótulo do contato do Instagram: "@usuario" se o nome parece um usuário, senão "Instagram". */
export function instagramHandleLabel(name?: string | null): string {
  const handle = name?.trim().replace(/^@/, "");
  return handle && /^[A-Za-z0-9._]{1,30}$/.test(handle) ? `@${handle}` : "Instagram";
}
