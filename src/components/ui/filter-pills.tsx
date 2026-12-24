"use client";

import { cn } from "@/lib/utils";
import { actionFocus } from "./action";

/** Filtros em pílula que agem na própria tela. Para filtros que mudam o endereço, use `FilterTabs`. */
export function FilterPills<T extends string | null>({ options, value, onChange, label, size = "default" }: {
  options: readonly { value: T; label: string; count?: number }[];
  value: T;
  onChange: (value: T) => void;
  /** Nome do grupo para leitores de tela. */
  label: string;
  /** `sm` em painéis estreitos. */
  size?: "default" | "sm";
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((option) => {
        const on = option.value === value;
        return (
          <button
            key={option.value ?? ""} type="button" aria-pressed={on} onClick={() => onChange(option.value)}
            className={cn(
              "rounded-full border px-3 py-1.5 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2", actionFocus,
              size === "sm" ? "text-xs" : "text-sm leading-5",
              on
                ? "border-signal/60 bg-signal/10 text-signal-ink panel:text-signal"
                : "border-ink/10 text-neutral hover:text-ink panel:border-white/10 panel:text-white/65 panel:hover:text-white",
            )}
          >
            {option.label}
            {option.count !== undefined && <span className="ml-2 tabular-nums opacity-70">{option.count.toLocaleString("pt-BR")}</span>}
          </button>
        );
      })}
    </div>
  );
}
