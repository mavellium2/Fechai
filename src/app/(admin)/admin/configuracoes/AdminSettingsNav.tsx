"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Cpu, History, ShieldCheck, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { ADMIN_SETTINGS_GROUPS, type AdminSettingsItem } from "./sections";

const ICONS: Record<AdminSettingsItem["key"], LucideIcon> = {
  seguranca: ShieldCheck,
  "modelos-de-ia": Cpu,
  historico: History,
};

/**
 * Menu das seções. Com espaço, fica ao lado do conteúdo, em grupos. Sem espaço,
 * vira uma faixa no topo com as três sempre à vista, sem rolagem escondida.
 *
 * As medidas seguem o espaço do conteúdo (`@container` no layout), porque o menu
 * do painel pode estar aberto ou recolhido na mesma largura de janela.
 */
export function AdminSettingsNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Seções de configurações"
      className="settings-surface grid grid-cols-3 gap-1 border border-white/10 bg-white/5 p-1 @2xl:flex @4xl:sticky @4xl:top-0 @4xl:flex-col @4xl:gap-4 @4xl:p-3"
    >
      {ADMIN_SETTINGS_GROUPS.map((group) => (
        <div key={group.label} className="contents @4xl:block">
          <p className="hidden px-2 pb-2 text-xs text-white/55 @4xl:block">{group.label}</p>
          <ul className="contents @4xl:block @4xl:space-y-1">
            {group.items.map((item) => (
              <NavLink key={item.key} item={item} active={pathname === item.href || pathname.startsWith(`${item.href}/`)} />
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function NavLink({ item, active }: { item: AdminSettingsItem; active: boolean }) {
  const Icon = ICONS[item.key];
  return (
    <li className="min-w-0 @2xl:flex-1">
      <Link
        href={item.href}
        aria-label={item.label}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex h-full flex-col items-center justify-center gap-1 rounded-2xl border px-1 py-2 text-center text-xs leading-4 transition-colors",
          "@2xl:flex-row @2xl:gap-2 @2xl:px-2 @2xl:text-sm @2xl:leading-5",
          "@4xl:justify-start @4xl:gap-3 @4xl:rounded-control @4xl:text-left",
          active
            ? "border-white/10 bg-white/10 font-medium text-white"
            : "border-transparent text-white/70 hover:bg-white/5 hover:text-white",
        )}
      >
        <span
          aria-hidden
          className={cn(
            "flex shrink-0 items-center justify-center rounded-control @4xl:h-8 @4xl:w-8 @4xl:bg-white/5",
            active && "text-signal-ink panel:text-signal",
          )}
        >
          <Icon size={16} />
        </span>
        <span className="@2xl:hidden">{item.short}</span>
        <span className="hidden @2xl:inline">{item.label}</span>
      </Link>
    </li>
  );
}
