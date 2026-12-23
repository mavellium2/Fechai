import { discoveryFields, type Niche } from "@/modules/agent-profile/fields";
import type { ChatOptions } from "./tools";

/** "(Botões mostrados: A | B)" e variações, em qualquer ponto da mensagem. */
const WRITTEN = /[([]\s*bot(?:ões|oes|ão|ao)\b[^:\n]*:\s*([^)\]\n]+)[)\]]/gi;

/**
 * Às vezes a IA escreve os botões em texto em vez de chamar a função. O texto
 * sai da mensagem e vira botão de verdade; se as opções forem de um campo da
 * ficha, valem as dele.
 */
export function writtenButtons(reply: string, niche: Niche): { content: string; options: ChatOptions | null } {
  const items = [...reply.matchAll(WRITTEN)].flatMap((m) => m[1]!.split("|").map((item) => item.trim()).filter(Boolean));
  const content = reply.replace(WRITTEN, "").replace(/\n{3,}/g, "\n\n").trim();
  if (items.length < 2) return { content, options: null };

  const field = discoveryFields(niche).find((f) => items.every((item) => f.options?.some((o) => o.label.toLowerCase() === item.toLowerCase())));
  return {
    content,
    options: field
      ? { field: field.key, multiple: field.kind === "multi" && field.key !== "separations", items: field.options!.map((o) => o.label) }
      : { multiple: false, items: items.slice(0, 8) },
  };
}
