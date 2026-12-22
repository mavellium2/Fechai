/** Milionésimos de dólar em "US$ 0,084". Abaixo de dez centavos entra a terceira casa, senão dias diferentes parecem iguais. */
export function formatUsd(micros: number): string {
  if (micros > 0 && micros < 1000) return "menos de US$ 0,001";
  const value = micros / 1_000_000;
  const digits = value > 0 && value < 0.1 ? 3 : 2;
  return value.toLocaleString("pt-BR", { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits });
}
