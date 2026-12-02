import { maskPhone } from "@/lib/br-lead";

/** Máscara do campo de bloqueio, que também aceita código do país e números estrangeiros. */
export function formatBlockedPhoneInput(value: string): string {
  const digits = value.replace(/\D/g, "");

  // O sinal + precisa sobreviver a cada tecla: sem ele a máscara local
  // cortaria o número antes de a pessoa terminar de digitar +55.
  if (value.trimStart().startsWith("+")) {
    if (!digits.startsWith("55")) return value;
    const local = digits.slice(2);
    return local.length <= 11 ? `+55${local ? ` ${maskPhone(local)}` : ""}` : value;
  }

  // Um 55 sem + pode ser o DDD de um número local. Só é código do país quando
  // há mais de 11 dígitos; os demais números longos ficam intactos.
  if (digits.length > 11) {
    return digits.startsWith("55") && digits.length <= 13
      ? `+55 ${maskPhone(digits.slice(2))}`
      : value;
  }

  return maskPhone(value);
}

/**
 * Exibe o número canônico de volta em forma de telefone BR. O nono dígito foi
 * descartado na entrada de propósito (ver `canonicalPhone`), então o que se
 * mostra é "(11) 8765-4321" mesmo quando a pessoa digitou o celular com nove —
 * a alternativa seria guardar as duas formas e ter que explicar qual vale.
 *
 * Mora aqui, sem Prisma, porque a tela (client component) usa: importar de
 * `blocklist.ts` levaria o Prisma e a trava de isolamento ao navegador.
 */
export function formatBlockedPhone(canonical: string): string {
  // Só 10 dígitos: depois de `canonicalPhone` um número BR é sempre DDD + 8. Um
  // canônico de 11 é estrangeiro (o `+1 415...` da vida) e vestir máscara de
  // DDD nele mostraria um número que não existe.
  if (canonical.length === 10) {
    return canonical.replace(/(\d{2})(\d{4})(\d{4})/, "($1) $2-$3");
  }
  return canonical;
}
