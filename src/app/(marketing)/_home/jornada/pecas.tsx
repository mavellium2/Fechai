import type { CSSProperties, ReactNode } from "react";
import { CheckCheck, Play } from "lucide-react";
import { cn } from "@/lib/utils";

/** Ordem de entrada dentro da face (ver `[data-passo]` em jornada.css). */
export const ordem = (p: number) => ({ "--p": p }) as CSSProperties;

/** Moldura das seis faces: quem, onde, e o conteúdo. */
export function Quadro({ titulo, onde, children }: { titulo: string; onde: string; children: ReactNode }) {
  return (
    <div className="flex h-full flex-col p-4 lg:p-7">
      <p className="flex items-baseline justify-between gap-3 border-b border-(--j-linha) pb-2.5 lg:pb-3.5">
        <span className="font-display text-[1.125em] font-semibold">{titulo}</span>
        <span className="text-[0.875em] text-(--j-txt2)">{onde}</span>
      </p>
      <div className="flex flex-1 flex-col justify-center gap-2 lg:gap-4">{children}</div>
    </div>
  );
}

export function Bolha({
  minha,
  hora,
  passo,
  children,
}: {
  /** Do agente ou da equipe; sem isto, é do contato. */
  minha?: boolean;
  hora?: string;
  passo?: number;
  children: ReactNode;
}) {
  return (
    <div
      {...(passo === undefined ? {} : { "data-passo": "", style: ordem(passo) })}
      className={cn(
        "w-fit max-w-[88%] rounded-surface px-3 py-2 lg:px-4 lg:py-3",
        minha ? "ml-auto rounded-br-sm bg-iris text-white" : "rounded-bl-sm bg-(--j-bolha)",
      )}
    >
      {children}
      {hora && (
        <span
          className={cn(
            "float-right ml-2 mt-[0.45em] flex items-center gap-1 font-mono text-[0.75em]",
            minha ? "text-white/85" : "opacity-75",
          )}
        >
          {hora}
          {minha && <CheckCheck size={12} aria-hidden />}
        </span>
      )}
    </div>
  );
}

const ONDA = [5, 9, 14, 8, 12, 16, 7, 11, 15, 9, 5, 10, 13, 7, 4];

/** Áudio do contato com o que ele disse, porque o agente entende os dois. */
export function Audio({ fala }: { fala: string }) {
  return (
    <div className="flex w-fit max-w-[88%] items-center gap-2.5 rounded-surface rounded-bl-sm bg-(--j-bolha) px-3 py-2 lg:gap-3 lg:px-4 lg:py-3">
      <Play size={14} className="shrink-0 fill-current" aria-hidden />
      <span className="flex h-4 items-center gap-0.5 text-(--j-txt2)">
        {ONDA.map((altura, i) => (
          <span key={i} className="w-0.5 rounded-full bg-current" style={{ height: altura }} />
        ))}
      </span>
      <span>“{fala}”</span>
    </div>
  );
}
