/** "1.234" / "12,3 mil" / "1,2 mi": compacto o bastante para caber num cartão. */
export function formatTokens(n: number): string {
  const short = (value: number) => value.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  if (n < 10_000) return n.toLocaleString("pt-BR");
  if (n < 1_000_000) return `${short(n / 1_000)} mil`;
  return `${short(n / 1_000_000)} mi`;
}
