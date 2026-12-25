import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { viewTabBar, viewTabClass, viewTabIcon } from "./view-tab-style";

/** As abas de `ViewTabs` quando cada uma é um endereço: o servidor carrega só a aberta. */
export function ViewTabLinks<T extends string>({ tabs, active, href, label }: {
  tabs: { id: T; label: string; icon: LucideIcon; count?: number }[]; active: T; href: (id: T) => string; label: string;
}) {
  return (
    <nav aria-label={label} className={viewTabBar}>
      {tabs.map(({ id, label: text, icon: Icon, count }) => {
        const on = id === active;
        return (
          <Link key={id} href={href(id)} aria-current={on ? "page" : undefined} className={viewTabClass(on)}>
            <Icon size={16} aria-hidden className={viewTabIcon(on)} />
            {text}
            {count !== undefined && <span className="tabular-nums opacity-90">{count.toLocaleString("pt-BR")}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
