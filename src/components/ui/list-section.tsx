import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** Linha de `ListSection` que abre algo: o link do título cobre a linha toda (`listRowLink`). */
export const listRow = "group relative flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4 transition-colors hover:bg-paper sm:px-6 panel:hover:bg-white/5";
export const listRowLink = "rounded-control font-medium text-ink after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-signal-ink group-hover:underline panel:text-white panel:focus-visible:after:ring-signal";

/** Bloco de lista agrupada (uma empresa e o que há nela): cabeçalho com ícone e as linhas embaixo. */
export function ListSection({ label, icon: Icon, title, subtitle, aside, children }: {
  /** Nome do bloco para leitores de tela. */
  label: string;
  icon: LucideIcon; title: ReactNode; subtitle?: ReactNode; aside?: ReactNode;
  /** As linhas (`<li>`). Sem elas fica só o cabeçalho. */
  children?: ReactNode;
}) {
  return (
    <section aria-label={label} className="overflow-hidden rounded-surface border border-ink/10 bg-white panel:border-white/10 panel:bg-white/5">
      <header className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 sm:px-6", children && "border-b border-ink/10 panel:border-white/10")}>
        <Icon size={16} aria-hidden className="shrink-0 text-neutral panel:text-white/55" />
        <h2 className="min-w-0 truncate font-display text-base font-semibold text-ink panel:text-white">{title}</h2>
        {subtitle && <span className="text-sm text-neutral panel:text-white/55">{subtitle}</span>}
        {aside && <span className="ml-auto text-sm tabular-nums text-neutral panel:text-white/55">{aside}</span>}
      </header>
      {children && <ul className="divide-y divide-ink/10 panel:divide-white/10">{children}</ul>}
    </section>
  );
}
