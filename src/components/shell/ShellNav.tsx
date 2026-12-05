"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, Bot, Building2, CalendarDays, CircleHelp, Columns3, Cpu, GitCompareArrows, HandCoins, Handshake, Home, Megaphone, MessageCircle, MessagesSquare, Plug, ScrollText, Send, Settings, Star, Tags, Users } from "lucide-react";
import { actionFocus } from "@/components/ui/action";
import { cn } from "@/lib/utils";

/**
 * Os `NAV` que alimentam este componente nascem em `layout.tsx` (Server
 * Component). Componentes de ícone do lucide-react não são serializáveis
 * pela fronteira server→client, então o layout manda só o nome (string) e o
 * componente é resolvido aqui, que já é client.
 */
const ICONS = {
  Home,
  Bot,
  MessageCircle,
  MessagesSquare,
  BarChart3,
  CalendarDays,
  Settings,
  Building2,
  Cpu,
  Star,
  Users,
  Columns3,
  Plug,
  HandCoins,
  ScrollText,
  Send,
  CircleHelp,
  Megaphone,
  Tags,
  Handshake,
  GitCompareArrows,
};

export type NavItem = { href: string; label: string; icon: keyof typeof ICONS };

/**
 * Navegação lateral dos painéis e da gaveta mobile. O estilo compartilhado
 * `tenant` vem de `tenant-shell.css` e usa a barra laranja para indicar a página.
 */
export function ShellNav({
  items,
  onNavigate,
  collapsed,
  variant = "admin",
}: {
  items: NavItem[];
  onNavigate?: () => void;
  collapsed?: boolean;
  variant?: "admin" | "tenant";
}) {
  const pathname = usePathname();

  return (
    <nav aria-label="Seções do painel" className="space-y-1">
      {items.map((item) => {
        const active = pathname === item.href || pathname.startsWith(item.href + "/");
        const Icon = ICONS[item.icon];
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            title={collapsed ? item.label : undefined}
            aria-label={collapsed ? item.label : undefined}
            className={cn(
              "relative flex items-center gap-2.5 rounded-control px-3 py-2 font-mono text-micro uppercase tracking-[0.15em] transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-paper panel:focus-visible:ring-offset-ink",
              variant === "tenant"
                ? `tenant-nav-link ${active ? "tenant-nav-active" : ""}`
                : cn(actionFocus, active ? "bg-signal/10 text-white" : "text-white/60 hover:bg-white/5 hover:text-white"),
              collapsed && variant !== "tenant" && "justify-center px-0",
            )}
          >
            {active && variant !== "tenant" && (
              <span
                aria-hidden
                className="absolute left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-signal-ink panel:bg-signal"
              />
            )}
            <Icon size={variant === "tenant" ? 20 : 16} className={cn("shrink-0", variant !== "tenant" && "text-signal")} aria-hidden />
            <span className={variant === "tenant" ? "tenant-nav-label" : collapsed ? "sr-only" : undefined} aria-hidden={variant === "tenant" && collapsed || undefined}>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
