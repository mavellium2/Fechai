import Link from "next/link";
import { cn } from "@/lib/utils";

export type SectionTab = { key: string; label: string; count?: number };

/**
 * Abas de uma seção das Configurações, com sublinhado na atual.
 *
 * São links de navegação, então usam `<nav>` + `aria-current`. As pílulas de
 * `FilterTabs` ficam para o que de fato filtra uma lista.
 */
export function SectionTabs({ tabs, active, href, label }: {
  tabs: readonly SectionTab[];
  active: string;
  href: (key: string) => string;
  label: string;
}) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-x-5 border-b border-white/10 @2xl:gap-x-8">
      {tabs.map((tab) => {
        const on = tab.key === active;
        return (
          <Link
            key={tab.key}
            href={href(tab.key)}
            aria-current={on ? "page" : undefined}
            className={cn(
              "-mb-px flex h-11 items-center gap-2 border-b-2 text-sm font-medium transition-colors",
              "focus-visible:rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-iris",
              on
                ? "border-signal text-white"
                : "border-transparent text-white/60 hover:border-ink/20 hover:text-white panel:hover:border-white/30",
            )}
          >
            {tab.label}
            {tab.count !== undefined && <span className="tabular-nums text-white/60">{tab.count}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
