"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { labelWhatsappNumber } from "./actions";

/** Nome do número ("Recepção"): só para a pessoa se achar quando houver vários. */
export function WhatsappNumberLabel({ unitId, slot, initial, placeholder }: { unitId?: string; slot: number; initial: string | null; placeholder?: string }) {
  const router = useRouter();
  const [value, setValue] = useState(initial ?? "");
  const [pending, start] = useTransition();

  function save() {
    if (value.trim() === (initial ?? "")) return;
    start(async () => {
      await labelWhatsappNumber(unitId, slot, value);
      router.refresh();
    });
  }

  return (
    <input
      aria-label="Nome do número"
      value={value}
      maxLength={40}
      disabled={pending}
      placeholder={placeholder ?? `Número ${slot + 1}`}
      onChange={(e) => setValue(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      className="field-sizing-content min-w-20 max-w-36 rounded-lg border border-transparent bg-transparent px-2 py-0.5 text-sm text-fg-soft placeholder:text-subtle hover:border-line-strong focus:border-line-strong focus:outline-none"
    />
  );
}
