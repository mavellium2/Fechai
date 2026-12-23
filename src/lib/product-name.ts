/**
 * Nome do produto nos textos ao cliente. Um lugar só, porque a marca vai mudar
 * (roteiro de entrada, "Como perguntar"). Vem de `PRODUCT_NAME`; o padrão é "Fechai".
 */
export function productName(): string {
  return process.env.PRODUCT_NAME?.trim() || "Fechai";
}

/** Troca a variável `{produto}` pelo nome do produto. */
export function withProduct(text: string): string {
  return text.replace(/\{produto\}/g, productName());
}
