/** Só as duas grafias brasileiras do mesmo celular; nunca um LID como telefone. */
export function contactPhoneAliases(phone: string): string[] {
  const aliases = [phone];
  if (/^55\d{2}9\d{8}$/.test(phone)) aliases.push(phone.slice(0, 4) + phone.slice(5));
  else if (/^55\d{2}[6-9]\d{7}$/.test(phone)) aliases.push(phone.slice(0, 4) + "9" + phone.slice(4));
  return aliases;
}

/**
 * "(11) 98765-4321" → "5511987654321"; `null` quando não parece um número
 * brasileiro. Aceita com ou sem o 55 e pontuação. Puro, para a tela e o servidor
 * validarem o número digitado pela mesma regra.
 */
export function normalizeBrazilianPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) return digits;
  return null;
}

/**
 * Forma canônica usada para comparar dois números.
 *
 * O dono digita "(11) 98765-4321"; o WhatsApp entrega "5511987654321" no JID.
 * Comparar as duas strings nunca casaria, e é exatamente esse o bug silencioso
 * que este bloqueio não pode ter: uma tela dizendo "bloqueado" com o agente
 * respondendo normalmente.
 *
 * A regra: só dígitos, sem o `55` do Brasil e **sem o nono dígito** de celular.
 * O nono dígito é o detalhe que morde — o mesmo aparelho aparece como
 * `5511987654321` ou `551187654321` conforme a origem, e o WhatsApp
 * historicamente entrega os dois. Reduzir ao DDD + 8 últimos dígitos faz as
 * duas formas colidirem de propósito.
 *
 * Fora do Brasil (ou número curto/estranho) os dígitos passam inteiros: sem
 * saber o país não dá para cortar nada com segurança, e cortar errado
 * bloquearia um número que ninguém pediu.
 */
export function canonicalPhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (!digits) return "";

  // Brasil: 55 + DDD (2) + 8 ou 9 dígitos.
  const withoutCountry =
    digits.length >= 12 && digits.length <= 13 && digits.startsWith("55")
      ? digits.slice(2)
      : digits;

  // DDD + 9 dígitos (celular com o nono): descarta o nono para casar com a
  // forma antiga do mesmo aparelho.
  if (withoutCountry.length === 11 && withoutCountry[2] === "9") {
    return withoutCountry.slice(0, 2) + withoutCountry.slice(3);
  }

  return withoutCountry;
}
