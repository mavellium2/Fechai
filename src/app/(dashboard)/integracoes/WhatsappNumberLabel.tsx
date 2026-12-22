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
      className="w-full max-w-xs rounded-lg border border-transparent bg-transparent px-2 py-1 text-sm font-semibold text-white placeholder:text-white/60 hover:border-white/15 focus:border-white/30 focus:outline-none"
    />
  );
}
