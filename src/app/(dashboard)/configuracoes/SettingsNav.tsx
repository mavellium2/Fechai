"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { SectionNav } from "@/components/ui/section-nav";
import type { SettingsGroup } from "./sections";

/** Menu de Configurações: diz ao menu de seções qual item está aberto. */
export function SettingsNav({ groups }: { groups: SettingsGroup[] }) {
  const pathname = usePathname();
  const requested = useSearchParams().get("secao");
  const keys = groups.flatMap((group) => group.items.map((item) => item.key));
  const route = ["equipe", "unidades", "historico", "acesso-suporte", "retencao"].find((key) => pathname.startsWith(`/configuracoes/${key}`));
  const current = route
    ? route
    : requested && keys.includes(requested)
      ? requested
      : "perfil";

  return <SectionNav groups={groups} current={current} label="Seções de configurações" />;
}
