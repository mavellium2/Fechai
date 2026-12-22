import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Step } from "./broadcast-draft";

const STEPS: { n: Step; label: string }[] = [
  { n: 1, label: "Mensagem" },
  { n: 2, label: "Para quem" },
  { n: 3, label: "Revisar e enviar" },
];

/** Etapas do disparo no topo. `canOpen` diz para quais dá para ir direto. */
export function WizardStepper({ step, busy, canOpen, onGo }: {
  step: Step;
  busy: boolean;
  canOpen: (step: Step) => boolean;
  onGo: (step: Step) => void;
}) {
  return (
    <nav aria-label="Etapas do disparo" className="lg:flex lg:justify-end">
      <ol className="flex flex-wrap items-center gap-1">
        {STEPS.map((s, i) => {
          const done = s.n < step;
          const current = s.n === step;
          const canGo = !current && !busy && canOpen(s.n);
          return (
            <li key={s.n} className="flex items-center gap-1">
              {i > 0 && <span className="h-px w-4 bg-white/20" aria-hidden />}
              <button
                type="button"
                disabled={!canGo}
                aria-current={current ? "step" : undefined}
                onClick={() => onGo(s.n)}
                className={cn(
                  "flex items-center gap-2 rounded-full px-3 py-1.5 text-sm transition-colors",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-iris",
                  current
                    ? "bg-iris/15 font-medium text-white"
                    : done
                      ? "text-white/75 enabled:hover:bg-white/5"
                      : "text-white/45",
                  canGo ? "cursor-pointer" : "cursor-default",
                )}
              >
                <span
                  className={cn(
                    "flex h-5 w-5 items-center justify-center rounded-full font-mono text-xs",
                    done ? "bg-success/20 text-success" : current ? "bg-iris text-white" : "bg-white/10",
                  )}
                  aria-hidden
                >
                  {done ? <Check size={12} /> : s.n}
                </span>
                {s.label}
                {done && <span className="sr-only">(concluída)</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
