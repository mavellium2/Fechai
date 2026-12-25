import type { ReactNode } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { actionFocus } from "./action";

/**
 * Bloco que abre e fecha, no lugar do triângulo que o navegador desenha no
 * `<summary>`. Continua sendo `<details>`: funciona sem JS, pelo teclado e
 * entra na busca da página do navegador.
 *
 * - `button`: controle solto, com borda (ex.: "Ver em tabela").
 * - `plain`: linha de apoio dentro de um item de lista.
 * - `panel`: caixa inteira, com o cabeçalho na largura toda.
 */
export function Disclosure({ label, openLabel, icon: Icon, variant = "button", className, children }: {
  label: ReactNode;
  /** Texto com o bloco aberto (ex.: "Ocultar tabela"). Sem ele, o rótulo não muda. */
  openLabel?: ReactNode;
  icon?: LucideIcon;
  variant?: "button" | "plain" | "panel";
  className?: string;
  children: ReactNode;
}) {
  const panel = variant === "panel";
  const accent = "text-signal-ink panel:text-signal";
  return (
    <details className={cn("group/disclosure text-sm", panel && "overflow-hidden rounded-control border border-line", className)}>
      <summary
        className={cn(
          "flex cursor-pointer select-none list-none items-center gap-2 rounded-control transition-colors [&::-webkit-details-marker]:hidden",
          "focus-visible:outline-none focus-visible:ring-2", actionFocus,
          variant === "button" && "min-h-10 w-fit border border-line-strong px-3 py-2 font-medium text-fg hover:bg-raised",
          variant === "plain" && "w-fit py-1 text-muted hover:text-fg",
          panel && "min-h-11 px-4 py-2 font-medium text-fg-soft hover:bg-raised focus-visible:ring-inset",
        )}
      >
        {Icon && <Icon size={16} aria-hidden className={cn("shrink-0", accent)} />}
        <span className={cn(panel && "min-w-0 flex-1")}>
          {openLabel ? <><span className="group-open/disclosure:hidden">{label}</span><span className="hidden group-open/disclosure:inline">{openLabel}</span></> : label}
        </span>
        <ChevronDown size={16} aria-hidden className={cn("shrink-0 transition-transform duration-200 ease-out group-open/disclosure:rotate-180 motion-reduce:transition-none", accent)} />
      </summary>
      {children}
    </details>
  );
}
