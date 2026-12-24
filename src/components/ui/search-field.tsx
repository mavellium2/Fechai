"use client";

import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { actionFocus, actionText } from "./action";
import { Input } from "./input";

/** Busca que filtra enquanto digita, com lupa e botão de limpar. */
export function SearchField({ value, onChange, label, placeholder, className }: {
  value: string; onChange: (value: string) => void;
  /** Nome do campo para leitores de tela. */
  label: string;
  placeholder: string; className?: string;
}) {
  return (
    <div className={cn("relative min-w-0", className)}>
      <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-signal-ink panel:text-signal" />
      <Input
        type="search" value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} aria-label={label}
        className={cn("pl-10 [&::-webkit-search-cancel-button]:hidden", value && "pr-10")}
      />
      {value && (
        <button type="button" aria-label="Limpar busca" onClick={() => onChange("")} className={cn("absolute right-2 top-1/2 -translate-y-1/2 rounded-control p-1.5 focus-visible:outline-none focus-visible:ring-2", actionText, actionFocus)}>
          <X size={16} aria-hidden />
        </button>
      )}
    </div>
  );
}
