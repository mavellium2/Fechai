/**
 * Seções de Configurações do admin. O menu e a página inicial da área leem daqui.
 * `short` é o começo do nome, para quando as três não cabem por extenso.
 */
export const ADMIN_SETTINGS_GROUPS = [
  {
    label: "Sua conta",
    items: [
      { key: "seguranca", href: "/admin/configuracoes/seguranca", label: "Verificação em duas etapas", short: "Verificação" },
    ],
  },
  {
    label: "Plataforma",
    items: [
      { key: "modelos-de-ia", href: "/admin/configuracoes/modelos-de-ia", label: "Modelos de IA", short: "Modelos de IA" },
      { key: "historico", href: "/admin/configuracoes/historico", label: "Histórico de atividades", short: "Histórico" },
    ],
  },
] as const;

export type AdminSettingsItem = (typeof ADMIN_SETTINGS_GROUPS)[number]["items"][number];
