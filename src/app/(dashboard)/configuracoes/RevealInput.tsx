"use client";

import { useState, type ComponentProps } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/**
 * Campo de senha com o olho dentro dele. O olho só existe quando há algo
 * digitado, e apagar tudo volta a esconder.
 */
export function RevealInput({ className, onChange, ...props }: Omit<ComponentProps<typeof Input>, "type">) {
  const [typed, setTyped] = useState(false);
  const [visible, setVisible] = useState(false);
  // Campo controlado pode ser preenchido por código ("Gerar senha").
  const filled = props.value === undefined ? typed : String(props.value).length > 0;

  return (
    <div className="relative">
      <Input
        {...props}
        type={visible ? "text" : "password"}
        className={cn("pr-11", className)}
        onChange={(event) => {
          const hasText = event.currentTarget.value.length > 0;
          setTyped(hasText);
          if (!hasText) setVisible(false);
          onChange?.(event);
        }}
      />
      {filled && (
        <button
          type="button"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? "Ocultar senha" : "Mostrar senha"}
          aria-pressed={visible}
          className="absolute inset-y-0 right-0 flex w-11 cursor-pointer items-center justify-center rounded-control text-white/55 transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-iris"
        >
          {visible ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
        </button>
      )}
    </div>
  );
}
