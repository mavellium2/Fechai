"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Option } from "@/modules/signup/questions";

/**
 * Opções em etiquetas que quebram linha. São radios (`max` 1) ou checkboxes de
 * verdade, então teclado e leitor de tela funcionam sem código extra.
 */
export function ChoiceGroup({
  name,
  label,
  options,
  selected,
  max,
  onChange,
  error,
  optional,
}: {
  name: string;
  label: string;
  options: readonly Option[];
  selected: string[];
  max: number;
  onChange: (selected: string[]) => void;
  error?: string;
  /** Mostra "Pular", que recolhe a pergunta sem resposta. */
  optional?: boolean;
}) {
  const single = max === 1;
  const hint = single || max >= options.length ? (single ? null : "Pode marcar vários.") : `Até ${max}.`;

  const [skipped, setSkipped] = useState(false);
  const link = "text-sm text-neutral underline underline-offset-2 hover:text-ink focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris";

  if (skipped) {
    return (
      <p className="flex items-baseline justify-between gap-3 text-sm text-neutral">
        <span>{label} · pulada</span>
        <button type="button" onClick={() => setSkipped(false)} className={link}>Responder</button>
      </p>
    );
  }

  return (
    <fieldset>
      <legend className="text-sm font-medium text-ink">{label}</legend>
      {hint && <p className="mt-1 text-sm text-neutral">{hint}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        {options.map((option) => {
          const checked = selected.includes(option.value);
          // No limite, as outras travam até a pessoa desmarcar uma.
          const disabled = !single && !checked && selected.length >= max;
          return (
            <label
              key={option.value}
              className={cn(
                "flex cursor-pointer items-center gap-1.5 rounded-control border px-3 py-2 text-sm transition-colors",
                "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-iris has-[:focus-visible]:ring-offset-1",
                checked ? "border-iris bg-iris/5 font-medium text-ink" : "border-ink/15 bg-white text-neutral hover:border-ink/30 hover:text-ink",
                disabled && "cursor-not-allowed opacity-50 hover:border-ink/15 hover:text-neutral",
              )}
            >
              <input
                type={single ? "radio" : "checkbox"}
                name={name}
                value={option.value}
                checked={checked}
                disabled={disabled}
                onChange={() =>
                  onChange(
                    single ? [option.value]
                      : checked ? selected.filter((value) => value !== option.value)
                      : [...selected, option.value],
                  )
                }
                className="sr-only"
              />
              {checked && <Check size={14} strokeWidth={3} className="shrink-0 text-iris" aria-hidden />}
              {option.label}
            </label>
          );
        })}
      </div>
      {optional && (
        <button type="button" onClick={() => { onChange([]); setSkipped(true); }} className={`mt-2 ${link}`} aria-label={`Pular: ${label}`}>
          Pular
        </button>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}
