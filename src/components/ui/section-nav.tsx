import Link from "next/link";
import { Activity, BarChart3, History, Images, ListChecks, Megaphone, Briefcase, Building2, Flag, ShoppingBag, CreditCard, HeartHandshake, IdCard, MapPin, Plug, Settings2, ShieldCheck, User, Users } from "lucide-react";
import { cn } from "@/lib/utils";

const ICONS = {
  profile: User,
  security: ShieldCheck,
  plan: CreditCard,
  service: MapPin,
  status: Activity,
  team: Users,
  units: Building2,
  integrations: Plug,
  identification: IdCard,
  business: Briefcase,
  partners: Megaphone,
  media: Images,
  usage: BarChart3,
  timeline: History,
  admin: Settings2,
  completeness: ListChecks,
  market: ShoppingBag,
  baseline: Flag,
  relationship: HeartHandshake,
};

export type SectionIcon = keyof typeof ICONS;
/** `pinned`: grupo do item aberto (uma pessoa); o nome aparece também na faixa estreita, que começa por ele. */
export type SectionGroup = { label: string; pinned?: boolean; items: { key: string; href: string; label: string; icon: SectionIcon }[] };

/** Menu lateral de seções (Configurações e ficha do cliente). Em tela estreita vira uma faixa que rola. */
export function SectionNav({ groups, current, label }: { groups: SectionGroup[]; current: string; label: string }) {
  return (
    <nav
      aria-label={label}
      className="settings-surface flex gap-1 overflow-x-auto rounded-surface border border-line bg-surface p-2 lg:sticky lg:top-0 lg:flex-col lg:gap-4 lg:max-h-[calc(100dvh-7.5rem)] lg:overflow-x-hidden lg:overflow-y-auto lg:p-3"
    >
      {groups.map((group) => (
        <div key={group.label} className={cn("flex gap-1 lg:flex-col", group.pinned && "order-first lg:order-none lg:border-t lg:border-line lg:pt-3")}>
          <p className={cn("px-3 py-1 text-xs text-muted", group.pinned ? "self-center whitespace-nowrap font-medium text-fg lg:self-auto" : "hidden lg:block")}>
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
                        ? "border-line bg-raised font-medium text-fg"
                        : "border-transparent text-muted hover:bg-raised hover:text-fg",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-soft",
                        active && "text-iris",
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
