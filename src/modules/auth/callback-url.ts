/**
 * Destino pedido antes do login (`/login?callbackUrl=`). Qualquer um monta esse
 * link, então só passa caminho interno: URL de outro site viraria redirect
 * aberto e `javascript:` seria executado pelo `router.push`.
 */
export function safeCallbackUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("/")) return null;

  // O parser resolve como o navegador (`//`, `\`, tabs, `..`), por isso a
  // conferência é no resultado e não no texto recebido.
  const base = "http://interno.invalid";
  const url = new URL(value, base);
  if (url.origin !== base || url.pathname.startsWith("//") || url.pathname === "/login") return null;

  return `${url.pathname}${url.search}${url.hash}`;
}
