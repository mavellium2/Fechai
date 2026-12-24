import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { actionFocus } from "@/components/ui/action";
import type { CloneStep } from "./useCloneStudio";

export const CLONE_STEPS: { id: CloneStep; label: string }[] = [
  { id: "route", label: "Origem e destino" },
  { id: "content", label: "O que copiar" },
  { id: "review", label: "Revisar" },
];

/** Passos já vistos são clicáveis; os próximos só pelo botão Continuar, que valida. */
export function CloneStepper({ step, onBack }: { step: CloneStep; onBack: (step: CloneStep) => void }) {
  const current = CLONE_STEPS.findIndex((item) => item.id === step);
  return (
    <ol aria-label="Etapas da cópia" className="flex items-center gap-2 sm:gap-4">
      {CLONE_STEPS.map((item, index) => {
        const done = index < current;
        const active = index === current;
        const content = (
          <>
            <span aria-hidden className={cn(
              "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-medium tabular-nums",
              active && "border-signal-ink bg-signal/10 text-signal-ink panel:border-signal panel:text-signal",
              done && "border-success bg-success/15 text-emerald-700 panel:text-success",
              !active && !done && "border-ink/20 text-neutral panel:border-white/20 panel:text-white/55",
            )}>
              {done ? <Check size={14} strokeWidth={3} /> : index + 1}
            </span>
            <span className={cn("text-sm", active ? "font-medium text-ink panel:text-white" : "hidden text-neutral sm:inline panel:text-white/60")}>{item.label}</span>
          </>
        );
        return (
          <li key={item.id} aria-current={active ? "step" : undefined} className="flex items-center gap-2 sm:gap-4">
            {index > 0 && <span aria-hidden className="h-px w-4 bg-ink/15 sm:w-10 panel:bg-white/15" />}
            {done ? (
              <button type="button" onClick={() => onBack(item.id)} aria-label={`Voltar para ${item.label}`} className={cn("flex items-center gap-2 rounded-control focus-visible:outline-none focus-visible:ring-2", actionFocus)}>{content}</button>
            ) : <span className="flex items-center gap-2">{content}</span>}
          </li>
        );
      })}
    </ol>
  );
}
