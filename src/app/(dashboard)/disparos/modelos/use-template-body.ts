import { useRef, useState } from "react";
import { bodyVariables, renumberVariables } from "@/modules/whatsapp/template-draft";
import { EMPTY_SLOT, KIND, type Kind, type Slot } from "./template-editor-rules";

/** Texto da mensagem com as variáveis: o que cada uma é e o exemplo que vai para a Meta. */
export function useTemplateBody(initial: string) {
  const [body, setBody] = useState(initial);
  const [slots, setSlots] = useState<Slot[]>([]);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const count = bodyVariables(body).length;
  const currentSlots: Slot[] = Array.from(
    { length: count },
    (_, i) => slots[i] ?? EMPTY_SLOT,
  );
  const examples = currentSlots.map((s) => s.example);
  const labels = currentSlots.map((s) => KIND[s.kind].label);

  function insert(kind: Kind) {
    const field = bodyRef.current;
    const n = count + 1;
    const token = `{{${n}}}`;
    const start = field?.selectionStart ?? body.length;
    const end = field?.selectionEnd ?? body.length;
    const before = body.slice(0, start);
    const spacer = before && !/\s$/.test(before) ? " " : "";
    setBody(before + spacer + token + body.slice(end));
    setSlots((current) => {
      const next = Array.from({ length: n }, (_, i) => current[i] ?? EMPTY_SLOT);
      next[n - 1] = { kind, example: KIND[kind].example };
      return next;
    });
    const caret = start + spacer.length + token.length;
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(caret, caret);
    });
  }

  function fixNumbering() {
    const { body: next, order } = renumberVariables(body);
    setSlots(order.map((old) => currentSlots[old - 1] ?? EMPTY_SLOT));
    setBody(next);
  }

  function setSlotExample(i: number, example: string) {
    setSlots(currentSlots.map((s, j) => (i === j ? { ...s, example } : s)));
  }

  return { body, setBody, bodyRef, count, currentSlots, examples, labels, insert, fixNumbering, setSlotExample };
}
