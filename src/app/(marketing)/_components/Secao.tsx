import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Seção clara das páginas públicas: mesma largura, respiro e linha de separação em todas. */
export function Secao({ id, className, children }: { id: string; className?: string; children: ReactNode }) {
  return (
    <section id={id} data-tom="dia" aria-labelledby={`${id}-titulo`} className="bg-paper text-ink">
      <div className="mx-auto max-w-6xl px-4">
        <div className={cn("border-t border-ink/10 py-20 lg:py-32", className)}>{children}</div>
      </div>
    </section>
  );
}

export function Titulo({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2
      id={`${id}-titulo`}
      className="text-balance font-display text-3xl font-bold leading-tight tracking-tight lg:text-5xl lg:leading-[1.1]"
    >
      {children}
    </h2>
  );
}

/** Link dentro de texto corrido. */
export const LINK_NO_TEXTO =
  "rounded-control font-medium text-ink underline decoration-ink/30 underline-offset-4 transition-colors hover:decoration-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-iris";

/** Título à esquerda, que acompanha a leitura, e conteúdo à direita. */
export const DUAS_COLUNAS = "grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)] lg:gap-16";
export const COLUNA_PRESA = "lg:sticky lg:top-28 lg:self-start";
