import type { SectionIcon } from "@/components/ui/section-nav";
import { hasPermission } from "@/lib/permissions";

/**
 * Seções de Configurações: o menu lateral e a página leem daqui, para nunca
 * oferecer um item que a página recusaria.
 */
export type SettingsSectionKey = "perfil" | "seguranca" | "plano" | "atendimento" | "status";

export type SettingsIcon = Extract<SectionIcon, "profile" | "security" | "plan" | "service" | "status" | "team" | "units" | "integrations" | "timeline">;

export type SettingsItem = { key: string; href: string; label: string; icon: SettingsIcon };
export type SettingsGroup = { label: string; items: SettingsItem[] };

export function settingsAccess(who: Parameters<typeof hasPermission>[0], affiliateOnly: boolean, accountActive = false) {
  const product = !affiliateOnly;
  const serviceArea = product && hasPermission(who, "agentes:configurar");
  const integrations = product && hasPermission(who, "integracoes:gerenciar");
  const team = product && hasPermission(who, "usuarios:gerenciar");
  const manageActiveAccount = product && accountActive && hasPermission(who, "conta:gerenciar");
  const sections: Record<SettingsSectionKey, boolean> = {
    perfil: true,
    seguranca: true,
    plano: product,
    status: product,
    atendimento: serviceArea || integrations,
  };
  return {
    serviceArea, integrations, team,
    audit: product && accountActive && hasPermission(who, "auditoria:ver"),
    supportApprovals: manageActiveAccount,
    retention: manageActiveAccount,
    sections,
  };
}

export function settingsGroups(access: ReturnType<typeof settingsAccess>): SettingsGroup[] {
  const section = (key: SettingsSectionKey, label: string, icon: SettingsIcon): SettingsItem[] =>
    access.sections[key]
      ? [{ key, label, icon, href: key === "perfil" ? "/configuracoes" : `/configuracoes?secao=${key}` }]
      : [];

  return [
    {
      label: "Conta",
      items: [
        ...section("perfil", "Perfil", "profile"),
        ...section("seguranca", "Segurança", "security"),
        ...section("plano", "Plano e uso", "plan"),
        ...(access.supportApprovals ? [{ key: "acesso-suporte", label: "Acesso de suporte", icon: "security" as const, href: "/configuracoes/acesso-suporte" }] : []),
        ...(access.retention ? [{ key: "retencao", label: "Retenção de dados", icon: "security" as const, href: "/configuracoes/retencao" }] : []),
        ...(access.audit ? [{ key: "historico", label: "Histórico", icon: "timeline" as const, href: "/configuracoes/historico" }] : []),
        ...(access.team
          ? [
              { key: "equipe", label: "Equipe", icon: "team" as const, href: "/configuracoes/equipe" },
              { key: "unidades", label: "Unidades", icon: "units" as const, href: "/configuracoes/unidades" },
            ]
          : []),
      ],
    },
    {
      label: "Atendimento",
      items: [...section("atendimento", "Área e bloqueios", "service"), ...section("status", "Status", "status")],
    },
    {
      label: "Conexões",
      items: access.integrations
        ? [{ key: "integracoes", label: "Integrações", icon: "integrations" as const, href: "/integracoes" }]
        : [],
    },
  ].filter((group) => group.items.length > 0);
}
