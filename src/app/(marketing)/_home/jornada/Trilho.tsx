import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { ETAPAS } from "./momentos";

const ULTIMA = ETAPAS.length - 1;

/** O mesmo contato andando pelo quadro de vendas enquanto a conversa acontece. */
export function Trilho({ etapa }: { etapa: number }) {
  const fechado = etapa === ULTIMA;
  return (
    <div className="jornada-trilho pt-3 lg:pt-0">
      <p className="flex items-baseline justify-between text-xs lg:text-sm">
        <span className="text-(--j-txt2)">No quadro de vendas</span>
        <span className="font-medium">{ETAPAS[etapa]}</span>
      </p>
      <div className="relative mt-3 h-4">
        <span className="absolute inset-x-0 top-1/2 h-px bg-(--j-linha)" />
        {ETAPAS.map((nome, i) => (
          <span
            key={nome}
            className="absolute top-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-(--j-txt2)"
            style={{ left: `${(i / ULTIMA) * 100}%` }}
          />
        ))}
        <span
          className={cn(
            "absolute top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-signal text-ink transition-[left,width,height] duration-500 ease-out",
            fechado ? "size-5" : "size-3.5",
          )}
          style={{ left: `${(etapa / ULTIMA) * 100}%` }}
        >
          {fechado && <Check size={12} strokeWidth={3.5} aria-hidden />}
        </span>
      </div>
    </div>
  );
}
