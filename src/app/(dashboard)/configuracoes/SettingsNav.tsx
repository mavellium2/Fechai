"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Activity, Building2, CreditCard, MapPin, Plug, ShieldCheck, User, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SettingsGroup, SettingsIcon } from "./sections";

const ICONS: Record<SettingsIcon, typeof User> = {
  profile: User,
  security: ShieldCheck,
  plan: CreditCard,
  service: MapPin,
  status: Activity,
  team: Users,
  units: Building2,
  integrations: Plug,
};

/** Menu lateral de Configurações. Em tela estreita vira uma faixa que rola. */
export function SettingsNav({ groups }: { groups: SettingsGroup[] }) {
  const pathname = usePathname();
  const requested = useSearchParams().get("secao");
  const keys = groups.flatMap((group) => group.items.map((item) => item.key));
  const route = ["equipe", "unidades"].find((key) => pathname.startsWith(`/configuracoes/${key}`));
  const current = route
    ? route
    : requested && keys.includes(requested)
      ? requested
      : "perfil";

  return (
    <nav
      aria-label="Seções de configurações"
      className="settings-surface flex gap-1 overflow-x-auto rounded-surface border border-ink/10 bg-white p-2 panel:border-white/10 panel:bg-white/5 lg:sticky lg:top-0 lg:flex-col lg:gap-4 lg:overflow-visible lg:p-3"
    >
      {groups.map((group) => (
        <div key={group.label} className="flex gap-1 lg:flex-col">
          <p className="hidden px-3 py-1 text-xs text-white/55 lg:block">
            {group.label}
          </p>
          <ul className="flex gap-1 lg:flex-col">
            {group.items.map((item) => {
              const Icon = ICONS[item.icon];
              const active = item.key === current;
              return (
                <li key={item.key}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-3 whitespace-nowrap rounded-control border px-2 py-2 text-sm transition-colors",
                      active
                        ? "border-white/10 bg-white/10 font-medium text-white"
                        : "border-transparent text-white/70 hover:bg-white/5 hover:text-white",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-white/5",
                        active && "text-iris panel:text-white",
                      )}
                    >
                      <Icon size={16} />
                    </span>
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
