/** Os 11 dígitos de um CPF válido, ou `null`. */
export function cpfDigits(value: unknown): string | null {
  const digits = typeof value === "string" || typeof value === "number" ? String(value).replace(/\D/g, "") : "";
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return null;
  const check = (size: number) =>
    (([...digits.slice(0, size)].reduce((total, digit, index) => total + Number(digit) * (size + 1 - index), 0) * 10) % 11) % 10;
  return check(9) === Number(digits[9]) && check(10) === Number(digits[10]) ? digits : null;
}

export const maskCpf = (digits: string) => `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**`;
